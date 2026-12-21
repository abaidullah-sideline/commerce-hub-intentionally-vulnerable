import { notFound, redirect } from 'next/navigation';
import { ListingEditor } from '@/components/ListingEditor';
import { ListingPreview } from '@/components/ListingPreview';
import { SellerCard } from '@/components/SellerCard';
import { WebhookTester } from '@/components/WebhookTester';
import { listingById, sellerById } from '@/lib/listings';
import { getSession } from '@/lib/session';

export default async function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect(`/auth/signin?next=/listings/${encodeURIComponent(id)}`);
  const listing = listingById(id);
  if (!listing || (listing.seller_id !== session.sellerId && session.role !== 'staff')) notFound();
  const seller = sellerById(listing.seller_id);
  if (!seller) notFound();
  return (
    <main>
      <ListingPreview listing={listing} />
      {listing.seller_id === session.sellerId && <ListingEditor listing={listing} />}
      <SellerCard seller={seller} />
      <WebhookTester endpoint={`/api/listings/${encodeURIComponent(listing.id)}/webhook-test`} />
    </main>
  );
}
