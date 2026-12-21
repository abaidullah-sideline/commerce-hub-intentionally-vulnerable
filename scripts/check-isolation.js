#!/usr/bin/env node
// Verifies that the application's startup and build paths are self-contained:
//  1. Source files in the npm workspaces only import other workspace files,
//     declared workspace packages, Node built-ins or installed dependencies.
//  2. If a Next.js build exists, its file traces (what `next start` would
//     load) reference only workspace files and node_modules.
//  3. No private reviewer records are stored inside the repository.
//  4. Packages outside the npm workspaces are not installed, are not run by
//     any root script, and contain only syntactically valid source.
// Exits non-zero with a list of problems if any check fails.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
/** @type {string[]} */
const workspaces = pkg.workspaces;
const workspaceDirs = workspaces.map((w) => resolve(root, w));
const workspaceNames = new Set(workspaceDirs.map((d) => JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).name));
const SKIP_DIRS = new Set(['node_modules', '.next', 'coverage', '.data']);
const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx']);
const PRIVATE_RECORD_NAMES = new Set(['ground-truth', '_ground_truth', 'benchmark-private']);

/** @type {string[]} */
const problems = [];
const rel = (/** @type {string} */ p) => relative(root, p) || '.';
const inside = (/** @type {string} */ child, /** @type {string} */ parent) => child === parent || child.startsWith(parent + sep);
const inWorkspace = (/** @type {string} */ p) => workspaceDirs.some((d) => inside(p, d));

/** @param {string} dir @param {(path: string) => void} visit */
function walk(dir, visit) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (PRIVATE_RECORD_NAMES.has(name)) problems.push(`private record directory inside the repository: ${rel(path)}`);
      if (!SKIP_DIRS.has(name) && name !== '.git') walk(path, visit);
    } else {
      visit(path);
    }
  }
}

// 1. Import graph of the workspaces.
const SPECIFIER = /(?:^|[^\w$.])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|(?:^|[^\w$.])import\s*\(\s*['"]([^'"]+)['"]\s*\)|(?:^|[^\w$.])import\s+['"]([^'"]+)['"]|(?:^|[^\w$.])require\s*\(\s*['"]([^'"]+)['"]\s*\)/gm;
let checkedFiles = 0;
for (const dir of workspaceDirs) {
  walk(dir, (file) => {
    if (!SOURCE_EXT.has(extname(file)) || file.endsWith('.d.ts')) return;
    checkedFiles++;
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(SPECIFIER)) {
      const spec = match[1] ?? match[2] ?? match[3] ?? match[4];
      if (!spec) continue;
      if (spec.startsWith('.') || spec.startsWith('/')) {
        const target = resolve(dirname(file), spec);
        if (!inWorkspace(target)) problems.push(`${rel(file)} imports ${spec}, which is outside the npm workspaces`);
      } else if (spec.startsWith('@commerce-hub/')) {
        const name = spec.split('/').slice(0, 2).join('/');
        if (!workspaceNames.has(name)) problems.push(`${rel(file)} imports unknown workspace package ${name}`);
      } else if (spec.startsWith('@/')) {
        const webDir = resolve(root, 'apps/web');
        if (!inside(file, webDir)) problems.push(`${rel(file)} uses the web-only "@/" alias`);
      }
    }
  });
}

// 2. Next.js output file traces.
const nextDir = resolve(root, 'apps/web/.next');
let tracedFiles = 0;
if (existsSync(nextDir)) {
  const allowedRoots = [...workspaceDirs, resolve(root, 'node_modules'), resolve(root, 'package.json')];
  walk(nextDir, (file) => {
    if (!file.endsWith('.nft.json')) return;
    const trace = JSON.parse(readFileSync(file, 'utf8'));
    for (const entry of trace.files ?? []) {
      const target = resolve(dirname(file), entry);
      tracedFiles++;
      if (inside(target, root) && !allowedRoots.some((r) => inside(target, r))) {
        problems.push(`build trace ${rel(file)} includes ${rel(target)}`);
      }
    }
  });
}

// 3. Private reviewer records (checked for the whole repository).
/** @type {string[]} */
const auxiliaryManifests = [];
walk(root, (file) => {
  if (/\.(ground-truth|private-report)\.json$/.test(file)) problems.push(`private record file inside the repository: ${rel(file)}`);
  if (file.endsWith(`${sep}package.json`) && dirname(file) !== resolve(root) && !workspaceDirs.includes(dirname(file)) && !inWorkspace(file)) {
    auxiliaryManifests.push(file);
  }
});

// 4. Auxiliary packages (package.json outside the npm workspaces) stay out of
//    the install, build and run paths: nothing installed into them, no root
//    script refers to them, and their sources are syntactically valid.
const ts = (await import('typescript')).default;
const rootScripts = Object.values(pkg.scripts ?? {}).join('\n');
let auxiliarySourceFiles = 0;
for (const manifest of auxiliaryManifests) {
  const dir = dirname(manifest);
  const dirRel = rel(dir);
  if (existsSync(join(dir, 'node_modules'))) problems.push(`${dirRel} has a node_modules directory; it is not meant to be installed`);
  if (rootScripts.includes(dirRel)) problems.push(`a root npm script refers to ${dirRel}`);
  walk(dir, (file) => {
    if (!SOURCE_EXT.has(extname(file)) || file.endsWith('.d.ts')) return;
    auxiliarySourceFiles++;
    const { diagnostics = [] } = ts.transpileModule(readFileSync(file, 'utf8'), {
      fileName: file,
      reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, allowJs: true },
    });
    for (const d of diagnostics) {
      problems.push(`${rel(file)}: syntax error: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
    }
  });
}

if (problems.length > 0) {
  console.error(`Isolation check failed (${problems.length} problem${problems.length === 1 ? '' : 's'}):`);
  for (const p of [...new Set(problems)]) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `Isolation check passed: ${checkedFiles} workspace source files, ${tracedFiles} traced build files, ` +
    `${auxiliaryManifests.length} auxiliary packages (${auxiliarySourceFiles} source files)` +
    (existsSync(nextDir) ? '' : ' (no Next.js build found; run `npm run build` to include traces)') +
    '.',
);
