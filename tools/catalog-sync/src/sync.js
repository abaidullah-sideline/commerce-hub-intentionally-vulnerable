import os from 'node:os';
import path from 'node:path';
import { getJson, download } from './feeds/http.js';
import { extract } from './feeds/unpack.js';
import { retailPrice } from './pricing/markup.js';
import { supplierDir, archiveStream, writeRows } from './storage/staging.js';

function normaliseItem(supplier, manifest, item) {
  return {
    supplier: supplier.id,
    sku: String(item.sku).slice(0, 64),
    title: String(item.title ?? '').slice(0, 200),
    category: String(item.category ?? 'uncategorised').slice(0, 64),
    cost_minor: Number.parseInt(item.cost_minor, 10),
    price_minor: retailPrice(supplier, manifest, item),
    currency: manifest.currency ?? 'USD',
    images: Array.isArray(item.images) ? item.images.map((name) => path.basename(String(name))) : [],
  };
}

export async function syncSupplier(config, supplierId, { dryRun = false, log = console } = {}) {
  const supplier = config.supplier(supplierId);
  const manifest = await getJson(supplier, supplier.manifest_url);
  const items = Array.isArray(manifest.items) ? manifest.items : [];
  const rows = items.filter((item) => item?.sku).map((item) => normaliseItem(supplier, manifest, item));
  log.info?.(`${supplier.id}: ${rows.length} products in batch ${manifest.batch}`);

  if (dryRun) return { supplier: supplier.id, batch: manifest.batch, products: rows.length, dryRun };

  const dir = await supplierDir(config.stagingDir ?? os.tmpdir(), supplier.id);
  if (manifest.images_url) {
    const archiveName = supplier.archive === 'zip' ? 'images.zip' : 'images.tar.gz';
    const archivePath = path.join(dir, archiveName);
    const imagesUrl = new URL(manifest.images_url, supplier.manifest_url);
    if (imagesUrl.origin !== new URL(supplier.manifest_url).origin) throw new Error(`${supplier.id}: images_url must be on the manifest host`);
    await download(supplier, imagesUrl.href, archiveStream(dir, archiveName));
    await extract(supplier.archive, archivePath, dir, manifest.batch);
  }
  await writeRows(dir, rows);
  return { supplier: supplier.id, batch: manifest.batch, products: rows.length };
}
