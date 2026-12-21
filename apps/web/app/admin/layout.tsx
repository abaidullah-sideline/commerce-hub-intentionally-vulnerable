import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Permission } from '@commerce-hub/domain';
import { humanize } from '@/lib/format';
import { requireStaff } from '@/lib/server/session';

export const metadata: Metadata = { title: { default: 'Back office', template: '%s · Back office' }, robots: { index: false } };

const SECTIONS: { href: string; label: string; permission: Permission | null }[] = [
  { href: '/admin', label: 'Dashboard', permission: null },
  { href: '/admin/orders', label: 'Orders', permission: 'orders:read_all' },
  { href: '/admin/returns', label: 'Returns', permission: 'returns:decide' },
  { href: '/admin/products', label: 'Products', permission: 'catalog:write' },
  { href: '/admin/inventory', label: 'Inventory', permission: 'inventory:read' },
  { href: '/admin/promotions', label: 'Promotions', permission: 'pricing:write' },
  { href: '/admin/customers', label: 'Customers', permission: 'customers:read' },
  { href: '/admin/reports', label: 'Reports', permission: 'reports:read' },
  { href: '/admin/outbox', label: 'Email outbox', permission: 'outbox:read' },
  { href: '/admin/users', label: 'Staff & roles', permission: 'users:manage' },
];

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireStaff('/admin');
  const visible = SECTIONS.filter((s) => s.permission === null || user.permissions.includes(s.permission));
  return (
    <div className="admin-shell">
      <nav className="admin-nav" aria-label="Back office">
        <p className="muted small">
          {user.fullName} · {humanize(user.role)}
        </p>
        {visible.map((s) => (
          <Link key={s.href} href={s.href}>
            {s.label}
          </Link>
        ))}
      </nav>
      <div className="stack">{children}</div>
    </div>
  );
}
