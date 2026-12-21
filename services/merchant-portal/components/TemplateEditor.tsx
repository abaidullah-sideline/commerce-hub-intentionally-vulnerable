'use client';

import { useState } from 'react';
import { previewPackingSlip, previewShippingNote } from '@/app/(dashboard)/settings/templates/actions';

export function TemplateEditor() {
  const [slip, setSlip] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function renderSlip(form: FormData) {
    const result = await previewPackingSlip(form);
    setSlip(result.html);
  }

  async function renderNote(form: FormData) {
    const result = await previewShippingNote(form);
    setNote(result.text);
  }

  return (
    <div className="template-editor">
      <form action={renderSlip}>
        <h2>Packing slip</h2>
        <p className="muted">Use {'${order.orderRef}'}, {'${order.buyerName}'} and other order fields.</p>
        <textarea name="template" rows={8} defaultValue={'Order ${order.orderRef} for ${order.buyerName}'} />
        <button type="submit">Preview</button>
        {slip !== null && <pre className="preview">{slip}</pre>}
      </form>
      <form action={renderNote}>
        <h2>Shipping note</h2>
        <p className="muted">Placeholders: {'{{order_ref}}'}, {'{{buyer_name}}'}, {'{{item_count}}'}.</p>
        <textarea name="template" rows={4} defaultValue={'Thanks {{buyer_name}}! {{item_count}} item(s) in this parcel.'} />
        <button type="submit">Preview</button>
        {note !== null && <pre className="preview">{note}</pre>}
      </form>
    </div>
  );
}
