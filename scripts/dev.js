#!/usr/bin/env node
// Starts the API, web app and job worker together for local development.
// All three bind to loopback only. Stop with Ctrl+C.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

if (!existsSync(new URL('../.data/commerce-hub.sqlite', import.meta.url)) && !process.env.DATABASE_PATH) {
  console.error('No local database found. Run `npm run db:reset` first.');
  process.exit(1);
}

const services = [
  { name: 'api', color: 36, args: ['run', 'dev:api'] },
  { name: 'web', color: 35, args: ['run', 'dev:web'] },
  { name: 'jobs', color: 33, args: ['run', 'dev:jobs'] },
];

const children = services.map(({ name, color, args }) => {
  const child = spawn('npm', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  const prefix = `\u001b[${color}m[${name}]\u001b[0m `;
  /** @param {import('node:stream').Readable} stream @param {NodeJS.WriteStream} out */
  const relay = (stream, out) => {
    let pending = '';
    stream.on('data', (/** @type {Buffer} */ chunk) => {
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) out.write(`${prefix}${line}\n`);
    });
  };
  relay(child.stdout, process.stdout);
  relay(child.stderr, process.stderr);
  child.on('exit', (code, signal) => {
    console.log(`${prefix}exited (${signal ?? code})`);
    shutdown(code ?? 1);
  });
  return child;
});

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 1_000).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
