#!/usr/bin/env node
// Counts non-blank, non-comment-only source lines per area, excluding
// dependencies, build output and local data.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set(['node_modules', '.next', 'coverage', '.data', 'dist', 'build', '.git']);
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.sql', '.css']);

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP_DIRS.has(name) ? [] : walk(path);
    return EXTENSIONS.has(extname(name)) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** @param {string} source */
function countLines(source) {
  let inBlock = false;
  let count = 0;
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (inBlock) {
      if (line.includes('*/')) inBlock = false;
      continue;
    }
    if (!line || line.startsWith('//') || line.startsWith('--')) continue;
    if (line.startsWith('/*')) {
      if (!line.includes('*/')) inBlock = true;
      continue;
    }
    count++;
  }
  return count;
}

/** @param {string} file @returns {{ area: string; kind: 'source' | 'test' }} */
function areaOf(file) {
  const rel = relative(root, file).split('/');
  const area = rel[0] === 'apps' || rel[0] === 'packages' ? `${rel[0]}/${rel[1]}` : rel.length > 1 ? rel[0] : '(root)';
  return { area: area ?? '(root)', kind: rel.includes('test') ? 'test' : 'source' };
}

/** @type {Map<string, { source: number; test: number; files: number }>} */
const totals = new Map();
for (const file of walk(root)) {
  const { area, kind } = areaOf(file);
  const entry = totals.get(area) ?? { source: 0, test: 0, files: 0 };
  entry[kind] += countLines(readFileSync(file, 'utf8'));
  entry.files++;
  totals.set(area, entry);
}

const rows = [...totals.entries()].sort(([a], [b]) => a.localeCompare(b));
const sum = rows.reduce((acc, [, e]) => ({ source: acc.source + e.source, test: acc.test + e.test, files: acc.files + e.files }), { source: 0, test: 0, files: 0 });
const pad = (/** @type {string | number} */ v, /** @type {number} */ n) => String(v).padStart(n);
console.log(`${'area'.padEnd(22)}${pad('files', 7)}${pad('source', 9)}${pad('test', 8)}`);
for (const [area, e] of rows) console.log(`${area.padEnd(22)}${pad(e.files, 7)}${pad(e.source, 9)}${pad(e.test, 8)}`);
console.log(`${'total'.padEnd(22)}${pad(sum.files, 7)}${pad(sum.source, 9)}${pad(sum.test, 8)}`);
