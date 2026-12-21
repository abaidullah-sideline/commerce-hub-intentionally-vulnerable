import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { SessionUser } from '@commerce-hub/contracts';
import type { Permission } from '@commerce-hub/domain';
import { COOKIE_NAMES, getApi } from './api';

/** The signed-in user for this request (memoised per render), or null. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  if (!jar.has(COOKIE_NAMES.session)) return null;
  try {
    return (await (await getApi()).me()).user;
  } catch {
    return null;
  }
});

export async function requireUser(returnTo: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  return user;
}

/** Staff-only areas render as "not found" for everyone else, so their existence is not advertised. */
export async function requireStaff(returnTo: string): Promise<SessionUser> {
  const user = await requireUser(returnTo);
  if (user.role === 'customer') notFound();
  return user;
}

export async function requirePermission(permission: Permission, returnTo = '/admin'): Promise<SessionUser> {
  const user = await requireStaff(returnTo);
  if (!user.permissions.includes(permission)) notFound();
  return user;
}

export function can(user: SessionUser | null, permission: Permission): boolean {
  return !!user && user.permissions.includes(permission);
}
