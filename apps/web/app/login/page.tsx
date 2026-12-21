import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/AuthForm';
import { loginAction } from '@/lib/actions/auth';
import { param } from '@/lib/format';
import { safeReturnTo } from '@/lib/safe-redirect';
import { getCurrentUser } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const returnTo = safeReturnTo(param((await searchParams).returnTo), '/account');
  if (await getCurrentUser()) redirect(returnTo);
  return (
    <div className="stack">
      <h1>Sign in</h1>
      <AuthForm mode="login" action={loginAction} returnTo={returnTo} />
      <p>
        New here? <Link href={`/register?returnTo=${encodeURIComponent(returnTo)}`}>Create an account</Link>
      </p>
    </div>
  );
}
