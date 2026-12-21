import type { ListingRow } from '@/lib/db';

export function ListingSummary({ listing }: { listing: ListingRow }) {
  const excerpt = listing.description_md.replace(/[#*_>`]/g, '').slice(0, 160);
  return (
    <li className="listing-summary">
      <a href={`/listings/${encodeURIComponent(listing.id)}`}>{listing.title}</a>
      <span className={`status ${listing.status}`}>{listing.status}</span>
      <p>{excerpt}</p>
    </li>
  );
}
