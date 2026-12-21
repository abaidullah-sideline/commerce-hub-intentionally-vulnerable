import { rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DEFAULT_DATABASE_PATH, openDatabase } from './connection.js';
import { migrate } from './migrate.js';
import { seedDatabase } from './seed/seed.js';

/**
 * Local developer CLI: `migrate`, `seed` or `reset` (delete, migrate, seed).
 * Uses DATABASE_PATH when set, otherwise the repository's `.data/` folder.
 * Refuses to run when NODE_ENV=production, because seeding writes demo
 * accounts and fabricated data.
 */
const command = process.argv[2];
const databasePath = resolve(process.env.DATABASE_PATH ?? DEFAULT_DATABASE_PATH);

if (process.env.NODE_ENV === 'production' && command !== 'migrate') {
  console.error('Refusing to seed or reset a database when NODE_ENV=production.');
  process.exit(1);
}

async function run() {
  switch (command) {
    case 'migrate': {
      const db = openDatabase(databasePath);
      const applied = migrate(db);
      db.close();
      console.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'Database schema is up to date.');
      return;
    }
    case 'reset': {
      for (const suffix of ['', '-wal', '-shm']) rmSync(`${databasePath}${suffix}`, { force: true });
      const db = openDatabase(databasePath);
      migrate(db);
      db.close();
      await seed();
      return;
    }
    case 'seed':
      await seed();
      return;
    default:
      console.error('Usage: node src/cli.js <migrate|seed|reset>');
      process.exit(2);
  }
}

async function seed() {
  const db = openDatabase(databasePath);
  migrate(db);
  const started = Date.now();
  const summary = await seedDatabase(db, { demoPassword: process.env.SEED_DEMO_PASSWORD || undefined });
  db.close();

  // Demo credentials are written to a git-ignored, owner-only file rather than printed.
  const credentialsFile = join(dirname(databasePath), 'demo-accounts.txt');
  const lines = [
    '# Local demo accounts for the synthetic CommerceHub dataset. Regenerated on every seed.',
    `# Password (all demo accounts): ${summary.demoPassword}`,
    ...summary.demoAccounts.map((a) => `${a.role.padEnd(13)} ${a.email}`),
    '',
  ];
  writeFileSync(credentialsFile, lines.join('\n'), { mode: 0o600 });

  console.log(`Seeded ${databasePath} in ${Date.now() - started} ms:`);
  for (const [table, count] of Object.entries(summary.counts)) console.log(`  ${table.padEnd(14)} ${count}`);
  console.log(`Demo account details written to ${credentialsFile}`);
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
