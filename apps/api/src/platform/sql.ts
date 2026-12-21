import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

/**
 * Typed helpers over node:sqlite prepared statements. All SQL in the API
 * goes through these with bound parameters; callers never interpolate
 * request data into SQL text.
 */
export function all<T>(db: DatabaseSync, sql: string, ...params: SQLInputValue[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}

export function one<T>(db: DatabaseSync, sql: string, ...params: SQLInputValue[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function run(db: DatabaseSync, sql: string, ...params: SQLInputValue[]): number {
  return Number(db.prepare(sql).run(...params).changes);
}

/** Escapes LIKE wildcards in user search text; use with `ESCAPE '\\'`. */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export const bool = (value: unknown): boolean => value === 1 || value === 1n || value === true;
