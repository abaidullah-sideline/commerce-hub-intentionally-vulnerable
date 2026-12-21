import { readFileSync } from 'node:fs';

const PLACEHOLDER = /\$\{([A-Z0-9_]+)\}/g;

function resolvePlaceholders(value) {
  if (typeof value === 'string') {
    return value.replace(PLACEHOLDER, (_, name) => {
      const resolved = process.env[name];
      if (resolved === undefined) throw new Error(`${name} must be set`);
      return resolved;
    });
  }
  if (Array.isArray(value)) return value.map(resolvePlaceholders);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolvePlaceholders(v)]));
  }
  return value;
}

export function loadConfig(file = new URL('../config/suppliers.json', import.meta.url)) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  return {
    stagingDir: resolvePlaceholders(raw.staging_dir),
    notify: raw.notify,
    suppliers: raw.suppliers,
    supplier(id) {
      const entry = raw.suppliers[id];
      if (!entry) throw new Error(`unknown supplier: ${id}`);
      return { id, ...resolvePlaceholders(entry) };
    },
  };
}
