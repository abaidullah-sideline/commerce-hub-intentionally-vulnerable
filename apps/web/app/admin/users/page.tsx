import type { Metadata } from 'next';
import { ROLES } from '@commerce-hub/domain';
import { ActionForm } from '@/components/ActionForm';
import { FilterForm } from '@/components/admin/FilterForm';
import { Pagination } from '@/components/ui';
import { updateUserAction } from '@/lib/actions/admin';
import { humanize, param } from '@/lib/format';
import { getApi } from '@/lib/server/api';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Staff & roles' };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requirePermission('users:manage');
  const sp = await searchParams;
  const filters = { q: param(sp.q), role: param(sp.role) };
  const page = Math.max(1, Number(param(sp.page)) || 1);
  const result = await (await getApi()).users({ ...filters, page });
  return (
    <>
      <h1>Staff &amp; roles</h1>
      <FilterForm>
        <input name="q" defaultValue={filters.q} placeholder="Name or email" aria-label="Search" maxLength={100} />
        <select name="role" defaultValue={filters.role ?? ''} aria-label="Role">
          <option value="">Any role</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {humanize(r)}
            </option>
          ))}
        </select>
      </FilterForm>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Role and status</th>
            </tr>
          </thead>
          <tbody>
            {result.items.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.fullName}
                  <div className="muted small">{u.email}</div>
                </td>
                <td>
                  {u.id === me.id ? (
                    <span className="muted small">{humanize(u.role)} (you)</span>
                  ) : (
                    <ActionForm action={updateUserAction} submitLabel="Save" buttonClassName="secondary" className="row">
                      <input type="hidden" name="userId" value={u.id} />
                      <select name="role" defaultValue={u.role} aria-label={`Role for ${u.email}`}>
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {humanize(r)}
                          </option>
                        ))}
                      </select>
                      <select name="status" defaultValue={u.status} aria-label={`Status for ${u.email}`}>
                        <option value="active">Active</option>
                        <option value="disabled">Disabled</option>
                      </select>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination basePath="/admin/users" page={result.page} pageSize={result.pageSize} total={result.total} params={filters} />
    </>
  );
}
