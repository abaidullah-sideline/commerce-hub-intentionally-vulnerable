import type { Metadata } from 'next';
import { OrdersTable } from '@/components/admin/OrdersTable';
import { Money, Stat } from '@/components/ui';
import { getApi } from '@/lib/server/api';
import { can, requireStaff } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  const user = await requireStaff('/admin');
  const d = await (await getApi()).dashboard();
  return (
    <>
      <h1>Dashboard</h1>
      <div className="grid stats">
        <Stat label="Orders today" value={d.ordersToday} />
        <Stat label="Revenue today" value={<Money minor={d.revenueTodayMinor} />} />
        <Stat label="Revenue, last 30 days" value={<Money minor={d.revenueLast30Minor} />} />
        <Stat label="Open orders" value={d.openOrders} />
        <Stat label="Awaiting picking" value={d.awaitingPicking} />
        <Stat label="Returns to review" value={d.pendingReturns} />
        <Stat label="Low-stock SKUs" value={d.lowStockSkus} />
      </div>
      {can(user, 'orders:read_all') && (
        <section>
          <h2>Recent orders</h2>
          <OrdersTable orders={d.recentOrders} />
        </section>
      )}
    </>
  );
}
