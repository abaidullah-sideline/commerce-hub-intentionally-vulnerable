'use client';

import { useActionState, useEffect, useRef, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import type { ActionState } from '@/lib/actions/state';

const initial: ActionState = { ok: false, message: null };

export function SubmitButton({ label, pendingLabel, className }: { label: string; pendingLabel?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {pending ? (pendingLabel ?? 'Working…') : label}
    </button>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return (
    <p role={state.ok ? 'status' : 'alert'} className={`notice ${state.ok ? 'ok' : 'error'}`}>
      {state.message}
    </p>
  );
}

interface ActionFormProps {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  submitLabel: string;
  pendingLabel?: string;
  children: ReactNode;
  className?: string;
  buttonClassName?: string;
  /** Clears the form after a successful submission (for "add" forms). */
  resetOnSuccess?: boolean;
}

/**
 * A form bound to a Server Action that shows pending state and the action's
 * success or error message. Field markup is passed in as children.
 */
export function ActionForm({ action, submitLabel, pendingLabel, children, className, buttonClassName, resetOnSuccess }: ActionFormProps) {
  const [state, formAction] = useActionState(action, initial);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnSuccess && state.ok) formRef.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form ref={formRef} action={formAction} className={className} noValidate={false}>
      {children}
      {state.fieldErrors && (
        <ul className="field-error">
          {Object.entries(state.fieldErrors).map(([field, message]) => (
            <li key={field}>
              {field}: {message}
            </li>
          ))}
        </ul>
      )}
      <FormMessage state={state} />
      <SubmitButton label={submitLabel} {...(pendingLabel ? { pendingLabel } : {})} {...(buttonClassName ? { className: buttonClassName } : {})} />
    </form>
  );
}
