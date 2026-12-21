import { HttpError } from '../middleware/errors.js';
import { parseObjectId } from '../lib/ids.js';

export class BillingService {
  constructor({ db }) {
    this.db = db;
  }

  async listInvoices({ partnerId, status } = {}) {
    const filter = {};
    if (typeof partnerId === 'string') filter.partnerId = parseObjectId(partnerId, 'partner id');
    if (typeof status === 'string') filter.status = status;
    return this.db.invoices.find(filter).sort({ issuedAt: -1 }).limit(200).toArray();
  }

  async voidInvoice(invoiceId, reason) {
    const _id = parseObjectId(invoiceId, 'invoice id');
    const result = await this.db.invoices.updateOne(
      { _id, status: 'open' },
      { $set: { status: 'void', voidReason: String(reason ?? '').slice(0, 200), voidedAt: new Date() } },
    );
    if (result.matchedCount === 0) throw new HttpError(409, 'invoice is not open', 'CONFLICT');
  }
}
