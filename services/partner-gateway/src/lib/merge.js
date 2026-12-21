const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Recursively copies `source` into `target`, merging nested objects. */
export function deepMerge(target, source) {
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (isPlainObject(value)) {
      if (!isPlainObject(target[key])) target[key] = {};
      deepMerge(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

/** Copies only the listed fields that are present on `source`. */
export function pickFields(target, source, fields) {
  for (const field of fields) {
    if (Object.hasOwn(source, field)) target[field] = source[field];
  }
  return target;
}
