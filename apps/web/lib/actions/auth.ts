'use server';

import { redirect } from 'next/navigation';
import { getApi } from '../server/api';
import { safeReturnTo } from '../safe-redirect';
import { failure, text, type ActionState } from './state';

export async function loginAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const returnTo = safeReturnTo(text(form, 'returnTo'), '/account');
  try {
    const api = await getApi({ relayCookies: true });
    await api.login({ email: text(form, 'email'), password: String(form.get('password') ?? '') });
  } catch (error) {
    return failure(error);
  }
  redirect(returnTo);
}

export async function registerAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const returnTo = safeReturnTo(text(form, 'returnTo'), '/account');
  const password = String(form.get('password') ?? '');
  if (password !== String(form.get('confirmPassword') ?? '')) {
    return { ok: false, message: 'Passwords do not match.', fieldErrors: { confirmPassword: 'Passwords do not match.' } };
  }
  try {
    const api = await getApi({ relayCookies: true });
    await api.register({ email: text(form, 'email'), password, fullName: text(form, 'fullName') });
  } catch (error) {
    return failure(error);
  }
  redirect(returnTo);
}

export async function logoutAction(): Promise<void> {
  try {
    await (await getApi({ relayCookies: true })).logout();
  } catch {
    // Signing out locally still proceeds if the session had already expired.
  }
  redirect('/');
}
