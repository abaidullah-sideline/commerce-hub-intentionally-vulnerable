import { spawn } from 'node:child_process';
import path from 'node:path';
import { isBatchId, ensureDir } from '../storage/staging.js';

function run(child, label) {
  return new Promise((resolve, reject) => {
    let stderr = '';
    child.stderr?.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${label} exited with ${code}: ${stderr.trim()}`)),
    );
  });
}

export async function extractTarball(file, supplierDir, batch) {
  if (!isBatchId(batch)) throw new Error('invalid batch id in manifest');
  const destination = await ensureDir(path.join(supplierDir, batch));
  await run(spawn('tar', ['-xzf', file, '-C', destination], { stdio: ['ignore', 'ignore', 'pipe'] }), 'tar');
  return destination;
}

export async function extractZip(file, supplierDir, batch) {
  const destination = path.join(supplierDir, String(batch));
  await ensureDir(destination);
  await run(
    spawn(`unzip -o -q ${file} -d ${destination}`, { shell: true, stdio: ['ignore', 'ignore', 'pipe'] }),
    'unzip',
  );
  return destination;
}

export function extract(kind, file, supplierDir, batch) {
  return kind === 'zip' ? extractZip(file, supplierDir, batch) : extractTarball(file, supplierDir, batch);
}
