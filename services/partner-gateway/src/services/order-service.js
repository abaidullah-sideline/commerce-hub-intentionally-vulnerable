import { HttpError } from '../middleware/errors.js';
import { parseObjectId } from '../lib/ids.js';

const ORDER_PROJECTION = { internalNotes: 0 };
const STATUS_FLOW = { label_created: 'shipped', in_transit: 'shipped', delivered: 'delivered', exception: 'on_hold' };

export class OrderService {
  constructor({ db }) {
    this.db = db;
  }

  async list(partnerId, { status, page = 1, pageSize = 25 } = {}) {
    const filter = { partnerId };
    if (typeof status === 'string') filter.status = status;
    const size = Math.min(Math.max(Number(pageSize) || 25, 1), 100);
    return this.db.orders
      .find(filter, { projection: ORDER_PROJECTION })
      .sort({ createdAt: -1 })
      .skip((Math.max(Number(page) || 1, 1) - 1) * size)
      .limit(size)
      .toArray();
  }

  async get(orderId) {
    const order = await this.db.orders.findOne({ _id: parseObjectId(orderId, 'order id') }, { projection: ORDER_PROJECTION });
    if (!order) throw new HttpError(404, 'order not found', 'NOT_FOUND');
    return order;
  }

  async getForPartner(partnerId, orderId) {
    const order = await this.db.orders.findOne({ _id: parseObjectId(orderId, 'order id'), partnerId }, { projection: ORDER_PROJECTION });
    if (!order) throw new HttpError(404, 'order not found', 'NOT_FOUND');
    return order;
  }

  async events(partnerId, orderId) {
    return this.db.orderEvents
      .find({ orderId: parseObjectId(orderId, 'order id'), partnerId })
      .sort({ at: 1 })
      .toArray();
  }

  async findByReference(partnerId, reference) {
    return this.db.orders.findOne({ partnerId, externalRef: String(reference) }, { projection: ORDER_PROJECTION });
  }

  async submit(partnerId, payload) {
    const lines = Array.isArray(payload.lines) ? payload.lines.slice(0, 200) : [];
    if (lines.length === 0) throw new HttpError(400, 'order has no lines', 'VALIDATION');
    const order = {
      partnerId,
      externalRef: String(payload.reference ?? '').slice(0, 64),
      lines: lines.map((l) => ({ sku: String(l.sku), quantity: Math.max(1, Math.trunc(Number(l.quantity) || 1)) })),
      shipTo: payload.shipTo ?? null,
      status: 'received',
      createdAt: new Date(),
    };
    const { insertedId } = await this.db.orders.insertOne(order);
    return { id: insertedId, status: order.status };
  }

  async applyCarrierEvent(carrierId, event) {
    const orderId = parseObjectId(event.reference, 'reference');
    const status = STATUS_FLOW[event.type];
    if (!status) throw new HttpError(400, 'unknown event type', 'VALIDATION');
    await this.db.orders.updateOne({ _id: orderId, carrierId }, { $set: { status, updatedAt: new Date() } });
    await this.db.orderEvents.insertOne({ orderId, carrierId, type: event.type, at: new Date() });
  }
}
