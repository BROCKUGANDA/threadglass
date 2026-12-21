import * as fs from 'node:fs';
import {
  evaluatePathSpecRule,
  formatPathSpecCliReport,
  parseAndValidatePathSpecYaml,
} from '../engine/pathspec';
import { SEED_EDGES, SEED_NODES, SEED_PATHSPEC_RULES } from '../engine/seed';

const args = process.argv.slice(2);
const command = (args[0] ?? 'test') as 'init' | 'validate' | 'test' | 'report' | 'diff';
const fileArg = args[1];

if (command === 'init') {
  const sample = SEED_PATHSPEC_RULES[0].yaml;
  console.log(JSON.stringify({ status: 'initialized', templateYaml: sample }, null, 2));
  process.exit(0);
}

const rules = fileArg && fs.existsSync(fileArg)
  ? (() => {
      const parsed = parseAndValidatePathSpecYaml(fs.readFileSync(fileArg, 'utf8'));
      if (!parsed.valid || !parsed.rule) {
        console.error(JSON.stringify({ valid: false, errors: parsed.errors }, null, 2));
        process.exit(2);
      }
      return [parsed.rule];
    })()
  : SEED_PATHSPEC_RULES;

if (command === 'validate') {
  console.log(JSON.stringify({ valid: true, rulesChecked: rules.length }, null, 2));
  process.exit(0);
}

const results = rules.map((r) => evaluatePathSpecRule(r, SEED_NODES, SEED_EDGES));
const report = formatPathSpecCliReport(command === 'diff' ? 'diff' : 'test', results);
console.log(JSON.stringify(report, null, 2));
process.exit(report.exitCode);
