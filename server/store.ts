/**
 * THREADGLASS server-owned document store.
 *
 * A small, dependency-free, SQLite-backed document database that replaces the
 * former third-party database dependency. It intentionally implements the subset of the
 * Firestore Admin API the server already uses (collection/doc/where/orderBy/
 * limit/get/set/update/delete, batches, transactions and server timestamps) so
 * business logic stays focused on THREADGLASS instead of database plumbing.
 *
 * Data lives in a single SQLite file (THREADGLASS_DB_PATH, default
 * ./data/threadglass.sqlite). Tests can use ":memory:".
 */
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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
      // Explicit null is a stored value (Firestore merge semantics).
      merged[key] = null;
    } else if (isPlainObject(value) && isPlainObject(merged[key])) {
      // Nested maps merge field-by-field, matching setDoc(..., {merge: true}).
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

  protected runQuery(): Array<{ id: string; data: DocData }> {
    const rows = this.db.loadCollection(this.collectionPath);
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
    return results;
  }

  async get(): Promise<QuerySnapshot> {
    const rows = this.runQuery();
    const docs = rows.map(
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
    const data = this.db.readDoc(this.collectionPath, this.id);
    return new DocSnapshotImpl(this, data ? cloneJson(data) : undefined);
  }

  async set(data: DocData, options?: { merge?: boolean }): Promise<void> {
    this.db.writeDoc(this.collectionPath, this.id, data, options?.merge === true);
  }

  async update(patch: DocData): Promise<void> {
    this.db.updateDoc(this.collectionPath, this.id, patch);
  }

  async delete(): Promise<void> {
    this.db.deleteDoc(this.collectionPath, this.id);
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
  set(ref: DocumentRef, data: DocData, options?: { merge?: boolean }): void;
  update(ref: DocumentRef, patch: DocData): void;
  delete(ref: DocumentRef): void;
}

export class WriteBatch {
  private readonly ops: Array<() => void> = [];

  constructor(private readonly db: StoreDb) {}

  set(ref: DocumentRef, data: DocData, options?: { merge?: boolean }): WriteBatch {
    this.ops.push(() => this.db.writeDoc(ref.collectionPath, ref.id, data, options?.merge === true));
    return this;
  }

  update(ref: DocumentRef, patch: DocData): WriteBatch {
    this.ops.push(() => this.db.updateDoc(ref.collectionPath, ref.id, patch));
    return this;
  }

  delete(ref: DocumentRef): WriteBatch {
    this.ops.push(() => this.db.deleteDoc(ref.collectionPath, ref.id));
    return this;
  }

  async commit(): Promise<void> {
    this.db.withSqlTransaction(() => {
      for (const op of this.ops) op();
    });
  }
}

export class StoreDb {
  readonly sqlite: DatabaseSync;
  private readonly selectAll;
  private readonly selectOne;
  private readonly upsert;
  private readonly deleteStmt;
  private txQueue: Promise<unknown> = Promise.resolve();

  constructor(databasePath: string) {
    if (databasePath !== ':memory:') {
      fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    }
    this.sqlite = new DatabaseSync(databasePath);
    if (databasePath !== ':memory:') {
      try {
        this.sqlite.exec('PRAGMA journal_mode = WAL');
      } catch {
        // WAL is an optimization; ignore on filesystems that reject it.
      }
    }
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        collection_path TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (collection_path, doc_id)
      );
      CREATE INDEX IF NOT EXISTS idx_documents_collection ON documents(collection_path);
    `);
    this.selectAll = this.sqlite.prepare(
      'SELECT doc_id, data FROM documents WHERE collection_path = ? ORDER BY doc_id ASC',
    );
    this.selectOne = this.sqlite.prepare(
      'SELECT data FROM documents WHERE collection_path = ? AND doc_id = ?',
    );
    this.upsert = this.sqlite.prepare(
      `INSERT INTO documents (collection_path, doc_id, data) VALUES (?, ?, ?)
       ON CONFLICT(collection_path, doc_id) DO UPDATE SET data = excluded.data`,
    );
    this.deleteStmt = this.sqlite.prepare(
      'DELETE FROM documents WHERE collection_path = ? AND doc_id = ?',
    );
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
    const run = async (): Promise<T> => {
      let result!: T;
      let failure: unknown;
      this.sqlite.exec('BEGIN IMMEDIATE');
      const tx: Transaction = {
        get: async (ref) => ref.get(),
        set: (ref, data, options) => {
          this.writeDoc(ref.collectionPath, ref.id, data, options?.merge === true);
        },
        update: (ref, patch) => {
          this.updateDoc(ref.collectionPath, ref.id, patch);
        },
        delete: (ref) => {
          this.deleteDoc(ref.collectionPath, ref.id);
        },
      };
      try {
        result = await fn(tx);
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

  withSqlTransaction<T>(fn: () => T): T {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  loadCollection(collectionPath: string): Array<{ id: string; data: DocData }> {
    const rows = this.selectAll.all(collectionPath) as Array<{ doc_id: string; data: string }>;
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

  readDoc(collectionPath: string, id: string): DocData | undefined {
    const row = this.selectOne.get(collectionPath, id) as { data: string } | undefined;
    if (!row) return undefined;
    try {
      return JSON.parse(row.data) as DocData;
    } catch {
      return undefined;
    }
  }

  writeDoc(collectionPath: string, id: string, data: DocData, merge: boolean): void {
    const existing = merge ? this.readDoc(collectionPath, id) : undefined;
    const finalData = applyMerge(existing, data, merge);
    this.upsert.run(collectionPath, id, JSON.stringify(finalData));
  }

  updateDoc(collectionPath: string, id: string, patch: DocData): void {
    const existing = this.readDoc(collectionPath, id);
    if (!existing) {
      throw new StoreError('not-found', `Document ${collectionPath}/${id} does not exist.`, 404);
    }
    const merged = applyMerge(existing, patch, true);
    this.upsert.run(collectionPath, id, JSON.stringify(merged));
  }

  deleteDoc(collectionPath: string, id: string): void {
    this.deleteStmt.run(collectionPath, id);
  }
}

export type Db = StoreDb;

let cachedDb: StoreDb | null = null;
let cachedPath: string | null = null;

export function resolveDatabasePath(): string {
  const configured = process.env.THREADGLASS_DB_PATH?.trim();
  if (configured) return configured;
  return path.join(process.cwd(), 'data', 'threadglass.sqlite');
}

/** Returns the process-wide document store (SQLite, lazily created). */
export function getDb(): StoreDb {
  const target = resolveDatabasePath();
  if (cachedDb && cachedPath === target) return cachedDb;
  if (cachedDb) {
    try {
      cachedDb.sqlite.close();
    } catch {
      // ignore close errors during swap
    }
  }
  cachedDb = new StoreDb(target);
  cachedPath = target;
  return cachedDb;
}

/** Test helper: open an isolated in-memory store. */
export function createMemoryDb(): StoreDb {
  return new StoreDb(':memory:');
}

/** Test helper: force the singleton to reopen (e.g. after changing THREADGLASS_DB_PATH). */
export function resetDbForTests(): void {
  if (cachedDb) {
    try {
      cachedDb.sqlite.close();
    } catch {
      // ignore
    }
  }
  cachedDb = null;
  cachedPath = null;
}
