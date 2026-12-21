import { redirect } from 'next/navigation';
import { ListingSummary } from '@/components/ListingSummary';
import { PayoutStatus } from '@/components/PayoutStatus';
import { listingsForSeller } from '@/lib/listings';
import { getSession } from '@/lib/session';

export default async function ListingsPage() {
  const session = await getSession();
  if (!session) redirect('/auth/signin?next=/listings');
  const listings = listingsForSeller(session.sellerId);
  return (
    <main>
      <h1>Your listings</h1>
      <PayoutStatus sellerId={session.sellerId} />
      <ul>
        {listings.map((listing) => (
          <ListingSummary key={listing.id} listing={listing} />
        ))}
      </ul>
    </main>
  );
}
