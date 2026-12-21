import { ApiError } from '@commerce-hub/contracts';

export interface ActionState {
  ok: boolean;
  message: string | null;
  fieldErrors?: Record<string, string>;
}

export const initialActionState: ActionState = { ok: false, message: null };

/** Converts an API failure into form state; unexpected errors become a generic message. */
export function failure(error: unknown): ActionState {
  if (error instanceof ApiError) {
    const issues = (error.details?.issues ?? []) as { path: string; message: string }[];
    const fieldErrors = Object.fromEntries(issues.filter((i) => i.path).map((i) => [i.path, i.message]));
    return { ok: false, message: error.message, ...(Object.keys(fieldErrors).length ? { fieldErrors } : {}) };
  }
  return { ok: false, message: 'Something went wrong. Please try again.' };
}

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

export function integer(form: FormData, name: string): number {
  const n = Number(text(form, name));
  return Number.isFinite(n) ? Math.trunc(n) : Number.NaN;
}

/** Parses a decimal currency amount typed by a person (e.g. "12.50") into minor units. */
export function minorUnits(form: FormData, name: string): number {
  const raw = text(form, name);
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(raw)) return Number.NaN;
  const [whole = '0', fraction = ''] = raw.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
