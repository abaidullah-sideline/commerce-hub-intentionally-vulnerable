import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthForm } from '@/components/AuthForm';
import { registerAction } from '@/lib/actions/auth';
import { param } from '@/lib/format';
import { safeReturnTo } from '@/lib/safe-redirect';

export const metadata: Metadata = { title: 'Create account' };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const returnTo = safeReturnTo(param((await searchParams).returnTo), '/account');
  return (
    <div className="stack">
      <h1>Create an account</h1>
      <AuthForm mode="register" action={registerAction} returnTo={returnTo} />
      <p>
        Already have an account? <Link href={`/login?returnTo=${encodeURIComponent(returnTo)}`}>Sign in</Link>
      </p>
    </div>
  );
}
