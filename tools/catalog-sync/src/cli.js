#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { loadConfig } from './config.js';
import { syncSupplier } from './sync.js';
import { sendRunSummary } from './notify/mailer.js';

const USAGE = `usage:
  catalog-sync list
  catalog-sync sync --supplier <id|all> [--dry-run] [--no-email]`;

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      supplier: { type: 'string', short: 's' },
      'dry-run': { type: 'boolean', default: false },
      'no-email': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [command] = positionals;
  if (values.help || !command) {
    console.log(USAGE);
    return 0;
  }

  const config = loadConfig();
  if (command === 'list') {
    for (const [id, supplier] of Object.entries(config.suppliers)) console.log(`${id}\t${supplier.name}`);
    return 0;
  }
  if (command !== 'sync' || !values.supplier) {
    console.error(USAGE);
    return 2;
  }

  const ids = values.supplier === 'all' ? Object.keys(config.suppliers) : [values.supplier];
  const results = [];
  for (const id of ids) {
    try {
      results.push(await syncSupplier(config, id, { dryRun: values['dry-run'] }));
    } catch (err) {
      console.error(`${id}: ${err.message}`);
      results.push({ supplier: id, error: err.message });
    }
  }
  if (!values['no-email'] && !values['dry-run']) await sendRunSummary(config.notify, results);
  return results.some((r) => r.error) ? 1 : 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    console.error(err.message);
    process.exit(1);
  },
);
