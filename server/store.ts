/**
 * THREADGLASS server-owned document store.
 *
 * Two interchangeable backends implement the same small document API:
 * - PostgreSQL (THREADGLASS_DATABASE_URL / DATABASE_URL) for durable production
 *   storage (e.g. Render PostgreSQL).
 * - SQLite via Node's built-in node:sqlite for local development, tests and
 *   single-instance deployments (THREADGLASS_DB_PATH, default
 *   ./data/threadglass.sqlite).
 *
 * The surface mirrors the subset of document operations the server needs:
 * collection/doc/where/orderBy/limit/get/set/update/delete, batches,
 * transactions and server timestamps.
 */
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

type DocData = Record<string, unknown>;

const SERVER_TIMESTAMP = Symbol('serverTimestamp');
const INCREMENT = Symbol('increment');

class FieldValueSentinel {
  constructor(
    readonly kind: typeof SERVER_TIMESTAMP | typeof INCREMENT,
    readonly operand?: number,
  ) {}
}

export const FieldValue = {
  serverTimestamp(): FieldValueSentinel {
    return new FieldValueSentinel(SERVER_TIMESTAMP);
  },
  increment(operand: number): FieldValueSentinel {
    return new FieldValueSentinel(INCREMENT, operand);
  },
  delete(): null {
    return null;
  },
};

export class StoreError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 500) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    this.status = status;
  }
}

function cloneJson<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
}

function resolveValue(value: unknown, existing?: unknown): unknown {
  if (value instanceof FieldValueSentinel) {
    if (value.kind === SERVER_TIMESTAMP) return new Date().toISOString();
    if (value.kind === INCREMENT) {
      const base = typeof existing === 'number' && Number.isFinite(existing) ? existing : 0;
      return base + (value.operand ?? 0);
    }
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    return value.map((item) => resolveValue(item)).filter((item) => item !== undefined);
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue;
      if (item instanceof FieldValueSentinel && item.kind === INCREMENT) {
        const base =
          existing && isPlainObject(existing) && typeof existing[key] === 'number'
            ? (existing[key] as number)
            : 0;
        out[key] = base + (item.operand ?? 0);
        continue;
      }
      const resolved = resolveValue(item, existing && isPlainObject(existing) ? existing[key] : undefined);
      if (resolved !== undefined) out[key] = resolved;
    }
    return out;
  }
  return value;
}

function applyMerge(existing: DocData | undefined, incoming: DocData, merge: boolean): DocData {
  const resolvedIncoming = resolveValue(incoming, existing) as DocData;
  if (!merge || !existing) return resolvedIncoming;
  const merged: DocData = { ...existing };
  for (const [key, value] of Object.entries(resolvedIncoming)) {
    if (value === null) {
      merged[key] = null;
    } else if (isPlainObject(value) && isPlainObject(merged[key])) {
      merged[key] = { ...(merged[key] as DocData), ...value };
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

function getField(data: DocData | undefined, field: string): unknown {
  if (!data) return undefined;
  if (!field.includes('.')) return data[field];
  return field.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[part];
    return undefined;
  }, data);
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return b === undefined || b === null ? 0 : -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  const as = JSON.stringify(a);
  const bs = JSON.stringify(b);
  return as < bs ? -1 : as > bs ? 1 : 0;
}

function matchesFilter(data: DocData, field: string, op: string, value: unknown): boolean {
  const actual = getField(data, field);
  switch (op) {
    case '==':
      return actual === value;
    case '!=':
      return actual !== value;
    case '<':
      return compareValues(actual, value) < 0;
    case '<=':
      return compareValues(actual, value) <= 0;
    case '>':
      return compareValues(actual, value) > 0;
    case '>=':
      return compareValues(actual, value) >= 0;
    case 'in':
      return Array.isArray(value) && value.includes(actual);
    case 'not-in':
      return Array.isArray(value) && !value.includes(actual);
    case 'array-contains':
      return Array.isArray(actual) && actual.includes(value);
    case 'array-contains-any':
      return Array.isArray(actual) && Array.isArray(value) && value.some((v) => actual.includes(v));
    default:
      throw new StoreError('invalid-argument', `Unsupported query operator: ${op}`, 400);
  }
}

function normalizeCollectionPath(collectionPath: string): string {
  const parts = collectionPath.split('/').filter(Boolean);
  if (parts.length === 0 || parts.length % 2 === 0) {
    throw new StoreError('invalid-argument', `Invalid collection path: ${collectionPath}`, 400);
  }
  return parts.join('/');
}

function splitDocPath(docPath: string): { collectionPath: string; id: string } {
  const parts = docPath.split('/').filter(Boolean);
  if (parts.length < 2 || parts.length % 2 !== 0) {
    throw new StoreError('invalid-argument', `Invalid document path: ${docPath}`, 400);
  }
  const id = parts[parts.length - 1];
  return { collectionPath: parts.slice(0, -1).join('/'), id };
}

/** Async SQL executor used by first-party auth tables. */
export interface SqlExecutor {
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
}

interface DocumentBackend {
  readonly kind: 'sqlite' | 'postgres';
  readonly sql: SqlExecutor;
  loadCollection(collectionPath: string): Promise<Array<{ id: string; data: DocData }>>;
  readDoc(collectionPath: string, id: string): Promise<DocData | undefined>;
  writeDoc(collectionPath: string, id: string, data: DocData, merge: boolean): Promise<void>;
  updateDoc(collectionPath: string, id: string, patch: DocData): Promise<void>;
  deleteDoc(collectionPath: string, id: string): Promise<void>;
  runTransaction<T>(fn: (tx: DocumentBackend) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// SQLite backend (local development / tests / single-instance deployments)
// ---------------------------------------------------------------------------

function normalizeSqliteParam(value: unknown): string | number | bigint | null | Uint8Array {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') return value;
  if (value instanceof Uint8Array) return value;
  return JSON.stringify(value);
}

class SqliteBackend implements DocumentBackend {
  readonly kind = 'sqlite' as const;
  readonly sql: SqlExecutor;
  private txQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly sqlite: DatabaseSync) {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        collection_path TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (collection_path, doc_id)
      );
      CREATE INDEX IF NOT EXISTS idx_documents_collection ON documents(collection_path);
    `);
    this.sql = {
      all: async <T>(statement: string, params: unknown[] = []) =>
        this.sqlite
          .prepare(statement)
          .all(...params.map(normalizeSqliteParam)) as T[],
      get: async <T>(statement: string, params: unknown[] = []) =>
        this.sqlite
          .prepare(statement)
          .get(...params.map(normalizeSqliteParam)) as T | undefined,
      run: async (statement: string, params: unknown[] = []) => {
        const result = this.sqlite.prepare(statement).run(...params.map(normalizeSqliteParam));
        return { changes: Number(result.changes ?? 0) };
      },
      exec: async (script: string) => {
        this.sqlite.exec(script);
      },
    };
  }

  async loadCollection(collectionPath: string): Promise<Array<{ id: string; data: DocData }>> {
    const rows = this.sqlite
      .prepare('SELECT doc_id, data FROM documents WHERE collection_path = ? ORDER BY doc_id ASC')
      .all(collectionPath) as Array<{ doc_id: string; data: string }>;
    const out: Array<{ id: string; data: DocData }> = [];
    for (const row of rows) {
      try {
        out.push({ id: row.doc_id, data: JSON.parse(row.data) as DocData });
      } catch {
        // Skip corrupt rows instead of failing every read in the collection.
      }
    }
    return out;
  }

  async readDoc(collectionPath: string, id: string): Promise<DocData | undefined> {
    const row = this.sqlite
      .prepare('SELECT data FROM documents WHERE collection_path = ? AND doc_id = ?')
      .get(collectionPath, id) as { data: string } | undefined;
    if (!row) return undefined;
    try {
      return JSON.parse(row.data) as DocData;
    } catch {
      return undefined;
    }
  }

  async writeDoc(collectionPath: string, id: string, data: DocData, merge: boolean): Promise<void> {
    const existing = merge ? await this.readDoc(collectionPath, id) : undefined;
    const finalData = applyMerge(existing, data, merge);
    this.sqlite
      .prepare(
        `INSERT INTO documents (collection_path, doc_id, data) VALUES (?, ?, ?)
         ON CONFLICT(collection_path, doc_id) DO UPDATE SET data = excluded.data`,
      )
      .run(collectionPath, id, JSON.stringify(finalData));
  }

  async updateDoc(collectionPath: string, id: string, patch: DocData): Promise<void> {
    const existing = await this.readDoc(collectionPath, id);
    if (!existing) {
      throw new StoreError('not-found', `Document ${collectionPath}/${id} does not exist.`, 404);
    }
    const merged = applyMerge(existing, patch, true);
    this.sqlite
      .prepare(
        `INSERT INTO documents (collection_path, doc_id, data) VALUES (?, ?, ?)
         ON CONFLICT(collection_path, doc_id) DO UPDATE SET data = excluded.data`,
      )
      .run(collectionPath, id, JSON.stringify(merged));
  }

  async deleteDoc(collectionPath: string, id: string): Promise<void> {
    this.sqlite
      .prepare('DELETE FROM documents WHERE collection_path = ? AND doc_id = ?')
      .run(collectionPath, id);
  }

  async runTransaction<T>(fn: (tx: DocumentBackend) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      let result!: T;
      let failure: unknown;
      this.sqlite.exec('BEGIN IMMEDIATE');
      try {
        result = await fn(this);
      } catch (error) {
        failure = error;
      }
      if (failure !== undefined) {
        this.sqlite.exec('ROLLBACK');
        throw failure;
      }
      this.sqlite.exec('COMMIT');
      return result;
    };
    const next = this.txQueue.then(run, run);
    this.txQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async close(): Promise<void> {
    try {
      this.sqlite.close();
    } catch {
      // ignore close errors
    }
  }
}

// ---------------------------------------------------------------------------
// PostgreSQL backend (durable production storage)
// ---------------------------------------------------------------------------

function toPgPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function parsePgData(raw: unknown): DocData | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as DocData;
    } catch {
      return undefined;
    }
  }
  if (typeof raw === 'object') return raw as DocData;
  return undefined;
}

type PgQueryable = pg.Pool | pg.PoolClient;

class PostgresBackend implements DocumentBackend {
  readonly kind = 'postgres' as const;
  readonly sql: SqlExecutor;
  private readonly pool: pg.Pool | null;
  private readonly client: pg.PoolClient | null;
  private schemaPromise: Promise<void> | null = null;

  constructor(config: { connectionString?: string; client?: pg.PoolClient; pool?: pg.Pool }) {
    if (config.client) {
      this.client = config.client;
      this.pool = null;
    } else {
      const connectionString = config.connectionString ?? '';
      const needsSsl =
        process.env.THREADGLASS_PGSSL === '1' ||
        /[?&]sslmode=require/.test(connectionString) ||
        /\.render\.com(:\d+)?\//.test(connectionString);
      this.pool = new pg.Pool({
        connectionString,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 15_000,
        ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
      });
      this.pool.on('error', (error) => {
        console.error('[tg-pg-pool-error]', error.message);
      });
      this.client = null;
    }
    const runner = this.runner();
    this.sql = {
      all: async <T>(statement: string, params: unknown[] = []) => {
        const result = await runner.query(toPgPlaceholders(statement), params);
        return result.rows as T[];
      },
      get: async <T>(statement: string, params: unknown[] = []) => {
        const result = await runner.query(toPgPlaceholders(statement), params);
        return result.rows[0] as T | undefined;
      },
      run: async (statement: string, params: unknown[] = []) => {
        const result = await runner.query(toPgPlaceholders(statement), params);
        return { changes: Number(result.rowCount ?? 0) };
      },
      exec: async (script: string) => {
        await runner.query(script);
      },
    };
  }

  private runner(): PgQueryable {
    return this.client ?? (this.pool as pg.Pool);
  }

  private ensureSchema(): Promise<void> {
    if (this.client) return Promise.resolve();
    if (!this.schemaPromise) {
      this.schemaPromise = (async () => {
        const runner = this.runner();
        await runner.query(`
          CREATE TABLE IF NOT EXISTS documents (
            collection_path TEXT NOT NULL,
            doc_id TEXT NOT NULL,
            data JSONB NOT NULL,
            PRIMARY KEY (collection_path, doc_id)
          );
          CREATE INDEX IF NOT EXISTS idx_documents_collection ON documents(collection_path);
        `);
      })().catch((error) => {
        this.schemaPromise = null;
        throw error;
      });
    }
    return this.schemaPromise;
  }

  async loadCollection(collectionPath: string): Promise<Array<{ id: string; data: DocData }>> {
    await this.ensureSchema();
    const result = await this.runner().query(
      'SELECT doc_id, data FROM documents WHERE collection_path = $1 ORDER BY doc_id ASC',
      [collectionPath],
    );
    const out: Array<{ id: string; data: DocData }> = [];
    for (const row of result.rows as Array<{ doc_id: string; data: unknown }>) {
      const data = parsePgData(row.data);
      if (data) out.push({ id: row.doc_id, data });
    }
    return out;
  }

  async readDoc(collectionPath: string, id: string): Promise<DocData | undefined> {
    await this.ensureSchema();
    const result = await this.runner().query(
      'SELECT data FROM documents WHERE collection_path = $1 AND doc_id = $2',
      [collectionPath, id],
    );
    const row = result.rows[0] as { data: unknown } | undefined;
    return row ? parsePgData(row.data) : undefined;
  }

  async writeDoc(collectionPath: string, id: string, data: DocData, merge: boolean): Promise<void> {
    await this.ensureSchema();
    const existing = merge ? await this.readDoc(collectionPath, id) : undefined;
    const finalData = applyMerge(existing, data, merge);
    await this.runner().query(
      `INSERT INTO documents (collection_path, doc_id, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (collection_path, doc_id) DO UPDATE SET data = EXCLUDED.data`,
      [collectionPath, id, JSON.stringify(finalData)],
    );
  }

  async updateDoc(collectionPath: string, id: string, patch: DocData): Promise<void> {
    await this.ensureSchema();
    const existing = await this.readDoc(collectionPath, id);
    if (!existing) {
      throw new StoreError('not-found', `Document ${collectionPath}/${id} does not exist.`, 404);
    }
    const merged = applyMerge(existing, patch, true);
    await this.runner().query(
      `INSERT INTO documents (collection_path, doc_id, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (collection_path, doc_id) DO UPDATE SET data = EXCLUDED.data`,
      [collectionPath, id, JSON.stringify(merged)],
    );
  }

  async deleteDoc(collectionPath: string, id: string): Promise<void> {
    await this.ensureSchema();
    await this.runner().query(
      'DELETE FROM documents WHERE collection_path = $1 AND doc_id = $2',
      [collectionPath, id],
    );
  }

  async runTransaction<T>(fn: (tx: DocumentBackend) => Promise<T>): Promise<T> {
    await this.ensureSchema();
    if (!this.pool) {
      // Already inside a transaction client: run inline.
      return fn(this);
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize read-modify-write transactions (rate limits, chain heads,
      // invite acceptance) so concurrent requests cannot fork state.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('threadglass_store_tx'))");
      const txBackend = new PostgresBackend({ client });
      const result = await fn(txBackend);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback failures
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    if (this.pool) {
      try {
        await this.pool.end();
      } catch {
        // ignore close errors
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Public document API (backend-agnostic)
// ---------------------------------------------------------------------------

export interface DocSnapshot {
  exists: boolean;
  id: string;
  ref: DocumentRef;
  data(): DocData | undefined;
}

export interface QuerySnapshot {
  docs: DocSnapshot[];
  size: number;
  empty: boolean;
  forEach(cb: (doc: DocSnapshot) => void): void;
}

interface Filter {
  field: string;
  op: string;
  value: unknown;
}

interface Order {
  field: string;
  direction: 'asc' | 'desc';
}

export class Query {
  protected filters: Filter[] = [];
  protected orders: Order[] = [];
  protected maxResults: number | null = null;

  constructor(
    protected readonly db: StoreDb,
    readonly collectionPath: string,
  ) {}

  where(field: string, op: string, value: unknown): Query {
    const next = this.clone();
    next.filters.push({ field, op, value });
    return next;
  }

  orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): Query {
    const next = this.clone();
    next.orders.push({ field, direction });
    return next;
  }

  limit(count: number): Query {
    const next = this.clone();
    next.maxResults = Math.max(0, Math.floor(count));
    return next;
  }

  protected clone(): Query {
    const next = new Query(this.db, this.collectionPath);
    next.filters = [...this.filters];
    next.orders = [...this.orders];
    next.maxResults = this.maxResults;
    return next;
  }

  async get(): Promise<QuerySnapshot> {
    const rows = await this.db.backend.loadCollection(this.collectionPath);
    let results = rows.filter((row) =>
      this.filters.every((filter) => matchesFilter(row.data, filter.field, filter.op, filter.value)),
    );
    if (this.orders.length > 0) {
      results = [...results].sort((a, b) => {
        for (const order of this.orders) {
          const cmp = compareValues(getField(a.data, order.field), getField(b.data, order.field));
          if (cmp !== 0) return order.direction === 'desc' ? -cmp : cmp;
        }
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
    }
    if (this.maxResults !== null) results = results.slice(0, this.maxResults);
    const docs = results.map(
      (row) =>
        new DocSnapshotImpl(
          new DocumentRef(this.db, `${this.collectionPath}/${row.id}`, this.collectionPath, row.id),
          cloneJson(row.data),
        ),
    );
    return {
      docs,
      size: docs.length,
      empty: docs.length === 0,
      forEach(cb) {
        docs.forEach(cb);
      },
    };
  }
}

export class CollectionRef extends Query {
  doc(id?: string): DocumentRef {
    const docId = id ?? randomBytes(10).toString('hex');
    return new DocumentRef(this.db, `${this.collectionPath}/${docId}`, this.collectionPath, docId);
  }

  async add(data: DocData): Promise<DocumentRef> {
    const ref = this.doc();
    await ref.set(data);
    return ref;
  }
}

export class DocumentRef {
  constructor(
    private readonly db: StoreDb,
    readonly path: string,
    readonly collectionPath: string,
    readonly id: string,
  ) {}

  collection(name: string): CollectionRef {
    return new CollectionRef(this.db, normalizeCollectionPath(`${this.path}/${name}`));
  }

  async get(): Promise<DocSnapshot> {
    const data = await this.db.backend.readDoc(this.collectionPath, this.id);
    return new DocSnapshotImpl(this, data ? cloneJson(data) : undefined);
  }

  async set(data: DocData, options?: { merge?: boolean }): Promise<void> {
    await this.db.backend.writeDoc(this.collectionPath, this.id, data, options?.merge === true);
  }

  async update(patch: DocData): Promise<void> {
    await this.db.backend.updateDoc(this.collectionPath, this.id, patch);
  }

  async delete(): Promise<void> {
    await this.db.backend.deleteDoc(this.collectionPath, this.id);
  }
}

class DocSnapshotImpl implements DocSnapshot {
  constructor(
    readonly ref: DocumentRef,
    private readonly value: DocData | undefined,
  ) {}

  get exists(): boolean {
    return this.value !== undefined;
  }

  get id(): string {
    return this.ref.id;
  }

  data(): DocData | undefined {
    return this.value === undefined ? undefined : cloneJson(this.value);
  }
}

export interface Transaction {
  get(ref: DocumentRef): Promise<DocSnapshot>;
  set(ref: DocumentRef, data: DocData, options?: { merge?: boolean }): Promise<void>;
  update(ref: DocumentRef, patch: DocData): Promise<void>;
  delete(ref: DocumentRef): Promise<void>;
}

export class WriteBatch {
  private readonly ops: Array<(db: StoreDb) => Promise<void>> = [];

  constructor(private readonly db: StoreDb) {}

  set(ref: DocumentRef, data: DocData, options?: { merge?: boolean }): WriteBatch {
    this.ops.push((txDb) => txDb.doc(ref.path).set(data, options));
    return this;
  }

  update(ref: DocumentRef, patch: DocData): WriteBatch {
    this.ops.push((txDb) => txDb.doc(ref.path).update(patch));
    return this;
  }

  delete(ref: DocumentRef): WriteBatch {
    this.ops.push((txDb) => txDb.doc(ref.path).delete());
    return this;
  }

  async commit(): Promise<void> {
    await this.db.backend.runTransaction(async (txBackend) => {
      const txDb = new StoreDb(txBackend);
      for (const op of this.ops) {
        await op(txDb);
      }
    });
  }
}

export class StoreDb {
  constructor(readonly backend: DocumentBackend) {}

  get kind(): 'sqlite' | 'postgres' {
    return this.backend.kind;
  }

  get sql(): SqlExecutor {
    return this.backend.sql;
  }

  collection(collectionPath: string): CollectionRef {
    return new CollectionRef(this, normalizeCollectionPath(collectionPath));
  }

  doc(docPath: string): DocumentRef {
    const { collectionPath, id } = splitDocPath(docPath);
    return new DocumentRef(this, `${collectionPath}/${id}`, collectionPath, id);
  }

  batch(): WriteBatch {
    return new WriteBatch(this);
  }

  async runTransaction<T>(fn: (tx: Transaction) => Promise<T> | T): Promise<T> {
    return this.backend.runTransaction(async (txBackend) => {
      const txDb = new StoreDb(txBackend);
      const tx: Transaction = {
        get: (ref) => txDb.doc(ref.path).get(),
        set: (ref, data, options) => txDb.doc(ref.path).set(data, options),
        update: (ref, patch) => txDb.doc(ref.path).update(patch),
        delete: (ref) => txDb.doc(ref.path).delete(),
      };
      return fn(tx);
    });
  }

  async close(): Promise<void> {
    await this.backend.close();
  }
}

export type Db = StoreDb;

export function resolveDatabasePath(): string {
  const configured = process.env.THREADGLASS_DB_PATH?.trim();
  if (configured) return configured;
  return path.join(process.cwd(), 'data', 'threadglass.sqlite');
}

export function resolvePostgresUrl(): string | null {
  const raw = (process.env.THREADGLASS_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  return raw || null;
}

function openSqliteStore(databasePath: string): StoreDb {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }
  const sqlite = new DatabaseSync(databasePath);
  if (databasePath !== ':memory:') {
    try {
      sqlite.exec('PRAGMA journal_mode = WAL');
    } catch {
      // WAL is an optimization; ignore on filesystems that reject it.
    }
    try {
      sqlite.exec('PRAGMA busy_timeout = 5000');
    } catch {
      // Busy timeout is best-effort; ignore when unsupported.
    }
  }
  return new StoreDb(new SqliteBackend(sqlite));
}

let cachedDb: StoreDb | null = null;
let cachedKey: string | null = null;

/** Returns the process-wide document store (PostgreSQL if configured, else SQLite). */
export function getDb(): StoreDb {
  const pgUrl = resolvePostgresUrl();
  const key = pgUrl ? `postgres:${pgUrl}` : `sqlite:${resolveDatabasePath()}`;
  if (cachedDb && cachedKey === key) return cachedDb;
  if (cachedDb) {
    void cachedDb.close();
  }
  cachedDb = pgUrl ? new StoreDb(new PostgresBackend({ connectionString: pgUrl })) : openSqliteStore(resolveDatabasePath());
  cachedKey = key;
  return cachedDb;
}

/** Test helper: open an isolated in-memory SQLite store. */
export function createMemoryDb(): StoreDb {
  return openSqliteStore(':memory:');
}

/** Test helper: force the singleton to reopen (e.g. after changing env). */
export function resetDbForTests(): void {
  if (cachedDb) {
    void cachedDb.close();
  }
  cachedDb = null;
  cachedKey = null;
}
