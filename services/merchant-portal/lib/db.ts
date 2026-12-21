import 'server-only';
import { DatabaseSync } from 'node:sqlite';

let instance: DatabaseSync | undefined;

export function db(): DatabaseSync {
  if (!instance) {
    instance = new DatabaseSync(process.env.MERCHANT_DB_PATH ?? '.data/merchant-portal.sqlite');
    instance.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  }
  return instance;
}

export interface SellerRow {
  id: string;
  display_name: string;
  email: string;
  password_hash: string;
  payout_iban: string;
  payout_holder: string;
  api_key_hash: string | null;
  role: 'seller' | 'staff';
  created_at: string;
}

export interface ListingRow {
  id: string;
  seller_id: string;
  title: string;
  description_md: string;
  price_minor: number;
  status: 'draft' | 'live' | 'paused';
  updated_at: string;
}
