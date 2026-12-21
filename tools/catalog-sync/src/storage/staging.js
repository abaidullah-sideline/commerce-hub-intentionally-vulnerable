import { createWriteStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import mkdirp from 'mkdirp';

const BATCH_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isBatchId(value) {
  return typeof value === 'string' && BATCH_ID.test(value);
}

export function ensureDir(dir) {
  return new Promise((resolve, reject) => {
    mkdirp(dir, { mode: 0o750 }, (err) => (err ? reject(err) : resolve(dir)));
  });
}

export async function supplierDir(stagingDir, supplierId) {
  return ensureDir(path.join(stagingDir, supplierId));
}

export function archiveStream(dir, name) {
  return createWriteStream(path.join(dir, path.basename(name)));
}

export async function writeRows(dir, rows) {
  const file = path.join(dir, 'products.ndjson');
  await writeFile(file, rows.map((row) => JSON.stringify(row)).join('\n') + '\n', { mode: 0o640 });
  return file;
}
