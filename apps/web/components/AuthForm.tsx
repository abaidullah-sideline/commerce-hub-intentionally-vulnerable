'use client';

import { useActionState } from 'react';
import type { ActionState } from '@/lib/actions/state';
import { FormMessage, SubmitButton } from './ActionForm';

const initial: ActionState = { ok: false, message: null };

export function AuthForm({
  mode,
  action,
  returnTo,
}: {
  mode: 'login' | 'register';
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  returnTo: string;
}) {
  const [state, formAction] = useActionState(action, initial);
  return (
    <form action={formAction} className="card" style={{ maxWidth: 420 }}>
      <input type="hidden" name="returnTo" value={returnTo} />
      {mode === 'register' && (
        <div className="field">
          <label htmlFor="fullName">Full name</label>
          <input id="fullName" name="fullName" autoComplete="name" required maxLength={120} />
        </div>
      )}
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
          minLength={mode === 'register' ? 12 : 1}
          maxLength={128}
        />
        {mode === 'register' && <p className="muted small">At least 12 characters. A short phrase works well.</p>}
      </div>
      {mode === 'register' && (
        <div className="field">
          <label htmlFor="confirmPassword">Confirm password</label>
          <input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required maxLength={128} />
        </div>
      )}
      <FormMessage state={state} />
      <SubmitButton label={mode === 'login' ? 'Sign in' : 'Create account'} pendingLabel={mode === 'login' ? 'Signing in…' : 'Creating…'} />
    </form>
  );
}
