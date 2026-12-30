import * as fs from 'node:fs';
import {
  evaluatePathSpecRule,
  formatPathSpecCliReport,
  parseAndValidatePathSpecYaml,
} from '../engine/pathspec';
import { SEED_EDGES, SEED_NODES, SEED_PATHSPEC_RULES } from '../engine/seed';
import type { PathSpecRule } from '../engine/types';

const args = process.argv.slice(2);
const command = (args[0] ?? 'test').toLowerCase();
let fileArg: string | undefined;
let mitigatedEdgeIds: string[] = [];
let tenantLabel = 'northstar-demo';
const validCommands = new Set(['init', 'validate', 'test', 'report', 'diff']);

const bail = (message: string): never => {
  console.error(JSON.stringify({ error: message, exitCode: 2 }, null, 2));
  process.exit(2);
};

for (let i = 1; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--file') {
    const value = args[++i];
    if (value === undefined || value.startsWith('-')) {
      bail(`--file requires a file path value${value === undefined ? '' : ` (got "${value}")`}.`);
    }
    fileArg = value;
  } else if (arg === '--mitigate') {
    const value = args[++i] ?? '';
    mitigatedEdgeIds.push(
      ...value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
  } else if (arg === '--tenant') {
    tenantLabel = args[++i] ?? tenantLabel;
  } else if (arg === '--strict') {
    // Accepted for CLI compatibility: exit codes are already strict by default
    // (INCONCLUSIVE and ERROR produce non-zero exits), so the flag adds nothing.
  } else if (arg.startsWith('-')) {
    bail(`Unknown flag "${arg}".`);
  } else if (!arg.startsWith('-') && !fileArg) {
    fileArg = arg;
  }
}

if (!validCommands.has(command)) {
  console.error(
    JSON.stringify(
      {
        error: `Unknown command "${command}". Expected init, validate, test, diff, or report.`,
        exitCode: 2,
      },
      null,
      2,
    ),
  );
  process.exit(2);
}

if (command === 'init') {
  const sample = SEED_PATHSPEC_RULES[0].yaml;
  console.log(
    JSON.stringify(
      { status: 'initialized', tenant: tenantLabel, templateYaml: sample },
      null,
      2,
    ),
  );
  process.exit(0);
}

let rules: PathSpecRule[] = SEED_PATHSPEC_RULES;
if (fileArg) {
  if (!fs.existsSync(fileArg)) {
    console.error(
      JSON.stringify({ valid: false, errors: [`PathSpec file not found: ${fileArg}`] }, null, 2),
    );
    process.exit(2);
  }
  let fileStat: ReturnType<typeof fs.statSync>;
  try {
    fileStat = fs.statSync(fileArg);
  } catch {
    console.error(
      JSON.stringify({ valid: false, errors: [`PathSpec file could not be read: ${fileArg}`] }, null, 2),
    );
    process.exit(2);
  }
  if (!fileStat.isFile()) {
    console.error(
      JSON.stringify({ valid: false, errors: [`PathSpec file is not a file: ${fileArg}`] }, null, 2),
    );
    process.exit(2);
  }
  // PathSpec policy gates documents at 16,000 characters (engine/pathspec.ts).
  // UTF-8 encodes at most 4 bytes per character, so a file larger than
  // 64,000 bytes can never pass that gate: check size before reading so a
  // multi-gigabyte file is rejected without loading it into memory.
  if (fileStat.size > 16000 * 4) {
    console.error(
      JSON.stringify(
        { valid: false, errors: [`PathSpec file exceeds 16KB maximum policy size (${fileStat.size} bytes).`] },
        null,
        2,
      ),
    );
    process.exit(2);
  }
  const parsed = parseAndValidatePathSpecYaml(fs.readFileSync(fileArg, 'utf8'));
  if (!parsed.valid || !parsed.rule) {
    console.error(JSON.stringify({ valid: false, errors: parsed.errors }, null, 2));
    process.exit(2);
  }
  rules = [parsed.rule];
}

if (command === 'validate') {
  const allValid = rules.every((rule) => parseAndValidatePathSpecYaml(rule.yaml).valid);
  console.log(
    JSON.stringify(
      {
        valid: allValid,
        rulesChecked: rules.length,
        source: fileArg ?? 'seed',
        tenant: tenantLabel,
      },
      null,
      2,
    ),
  );
  process.exit(allValid ? 0 : 2);
}

const evaluateAll = (edges = SEED_EDGES) =>
  rules.map((r) =>
    evaluatePathSpecRule(r, SEED_NODES, edges, {
      mitigatedEdgeIds,
    }),
  );

const activeEdges = SEED_EDGES.filter((e) => !mitigatedEdgeIds.includes(e.id));
const results = evaluateAll(activeEdges);

if (command === 'diff') {
  const baselineResults = rules.map((r) =>
    evaluatePathSpecRule(r, SEED_NODES, SEED_EDGES),
  );
  const report = formatPathSpecCliReport(
    'diff',
    results.map((after, idx) => {
      const before = baselineResults[idx];
      if (before.outcome === after.outcome) return after;
      return {
        ...after,
        reason: `[DIFF ${before.outcome} → ${after.outcome}] ${after.reason}`,
      };
    }),
  );
  console.log(
    JSON.stringify(
      {
        ...report,
        tenant: tenantLabel,
        mitigatedEdgeIds,
        baselineSummary: {
          passed: baselineResults.filter((r) => r.outcome === 'PASS').length,
          failed: baselineResults.filter((r) => r.outcome === 'FAIL').length,
          inconclusive: baselineResults.filter((r) => r.outcome === 'INCONCLUSIVE').length,
        },
      },
      null,
      2,
    ),
  );
  process.exit(report.exitCode);
}

const report = formatPathSpecCliReport('test', results);

if (command === 'report') {
  const lines = [
    `THREADGLASS PathSpec Report (${tenantLabel})`,
    `Mitigations active: ${mitigatedEdgeIds.length}`,
    '',
    ...results.map(
      (r, i) =>
        `${String(i + 1).padStart(2, '0')}. [${r.outcome}] ${r.ruleName} (v${r.version}) — ${r.reason}`,
    ),
    '',
    `Summary: ${report.summary.passed} PASS, ${report.summary.failed} FAIL, ${report.summary.inconclusive} INCONCLUSIVE, ${report.summary.errors} ERROR (exit ${report.exitCode})`,
  ];
  console.log(lines.join('\n'));
  process.exit(report.exitCode);
}

console.log(JSON.stringify({ ...report, tenant: tenantLabel, mitigatedEdgeIds }, null, 2));
process.exit(report.exitCode);
