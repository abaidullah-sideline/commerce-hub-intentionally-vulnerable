import { renderListingMarkdown } from '@/lib/markdown';
import type { ListingRow } from '@/lib/db';

export function ListingPreview({ listing }: { listing: ListingRow }) {
  return (
    <article className="preview">
      <h2>{listing.title}</h2>
      <p className="price">{(listing.price_minor / 100).toFixed(2)}</p>
      <div className="description" dangerouslySetInnerHTML={{ __html: renderListingMarkdown(listing.description_md) }} />
    </article>
  );
}
