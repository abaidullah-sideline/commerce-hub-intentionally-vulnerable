import 'server-only';
import { db, type ListingRow, type SellerRow } from './db';

export function listingsForSeller(sellerId: string): ListingRow[] {
  return db()
    .prepare('SELECT * FROM listings WHERE seller_id = ? ORDER BY updated_at DESC LIMIT 200')
    .all(sellerId) as unknown as ListingRow[];
}

export function listingById(id: string): ListingRow | undefined {
  return db().prepare('SELECT * FROM listings WHERE id = ?').get(id) as unknown as ListingRow | undefined;
}

export function sellerById(id: string): SellerRow | undefined {
  return db().prepare('SELECT * FROM sellers WHERE id = ?').get(id) as unknown as SellerRow | undefined;
}

export function updateListing(id: string, sellerId: string, fields: { title: string; descriptionMd: string; priceMinor: number }): ListingRow | undefined {
  db()
    .prepare(
      "UPDATE listings SET title = ?, description_md = ?, price_minor = ?, updated_at = datetime('now') WHERE id = ? AND seller_id = ?",
    )
    .run(fields.title, fields.descriptionMd, fields.priceMinor, id, sellerId);
  const row = listingById(id);
  return row && row.seller_id === sellerId ? row : undefined;
}

export function deleteListingById(id: string): void {
  db().prepare('DELETE FROM listings WHERE id = ?').run(id);
}

export function setListingStatus(id: string, status: ListingRow['status']): void {
  db().prepare("UPDATE listings SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
}

export function searchListings(pattern: RegExp, limit = 50): Pick<ListingRow, 'id' | 'title' | 'price_minor'>[] {
  const rows = db().prepare("SELECT id, title, price_minor FROM listings WHERE status = 'live'").all() as unknown as Pick<
    ListingRow,
    'id' | 'title' | 'price_minor'
  >[];
  return rows.filter((row) => pattern.test(row.title)).slice(0, limit);
}
