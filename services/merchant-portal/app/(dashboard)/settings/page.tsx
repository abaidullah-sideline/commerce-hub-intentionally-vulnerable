import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ProfilePanel } from '@/components/ProfilePanel';
import { getSession } from '@/lib/session';
import { listingsForSeller, sellerById } from '@/lib/listings';

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect('/auth/signin?next=/settings');
  const seller = sellerById(session.sellerId);
  const live = listingsForSeller(session.sellerId).filter((l) => l.status === 'live').length;
  return (
    <main>
      <h1>Settings</h1>
      <ProfilePanel initialName={seller?.display_name ?? session.displayName} />
      <p>{live} live listings</p>
      <p>
        <Link href="/settings/templates">Packing slip and shipping note templates</Link>
      </p>
    </main>
  );
}
