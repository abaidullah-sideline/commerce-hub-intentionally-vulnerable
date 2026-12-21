import Link from 'next/link';
import type { ReactNode } from 'react';
import { requireUser } from '@/lib/server/session';

export default async function AccountLayout({ children }: { children: ReactNode }) {
  const user = await requireUser('/account');
  return (
    <div className="admin-shell">
      <nav className="admin-nav" aria-label="Account">
        <p className="muted small">Signed in as {user.fullName}</p>
        <Link href="/account">Profile</Link>
        <Link href="/account/orders">Orders</Link>
        <Link href="/account/returns">Returns</Link>
        <Link href="/account/addresses">Addresses</Link>
        <Link href="/account/notifications">Messages</Link>
      </nav>
      <div className="stack">{children}</div>
    </div>
  );
}
