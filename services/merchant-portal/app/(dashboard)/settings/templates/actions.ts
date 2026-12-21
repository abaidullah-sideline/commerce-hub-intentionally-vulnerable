'use server';

import { requireSession } from '@/lib/session';

interface PackingSlipData {
  orderRef: string;
  buyerName: string;
  lines: { title: string; quantity: number }[];
}

const SAMPLE: PackingSlipData = {
  orderRef: 'CH-104233',
  buyerName: 'Rowan Hale',
  lines: [{ title: 'Ceramic pour-over set', quantity: 1 }],
};

/** Renders a seller's custom packing-slip template against sample data. */
export async function previewPackingSlip(form: FormData) {
  await requireSession();
  const template = String(form.get('template') ?? '');
  const render = new Function('order', `return \`${template}\`;`) as (order: PackingSlipData) => string;
  return { html: render(SAMPLE) };
}

const PLACEHOLDERS: Record<string, (order: PackingSlipData) => string> = {
  order_ref: (o) => o.orderRef,
  buyer_name: (o) => o.buyerName,
  item_count: (o) => String(o.lines.reduce((n, l) => n + l.quantity, 0)),
};

/** Renders a template that uses {{placeholder}} tokens from the fixed list above. */
export async function previewShippingNote(form: FormData) {
  await requireSession();
  const template = String(form.get('template') ?? '').slice(0, 2_000);
  const text = template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, name: string) => PLACEHOLDERS[name]?.(SAMPLE) ?? match);
  return { text };
}
