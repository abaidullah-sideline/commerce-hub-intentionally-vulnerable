import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const CLIENT_VERSION = '1.8.3';
const USER_AGENT = 'partner-gateway/' + CLIENT_VERSION + ' (+ops@commerce-hub.test)';
const CARRIER_API_KEY = 'crk_live_' + 'b9F2kQ7xLm4PZt8w' + 'Vn3RcY6sHqJd5Ua1';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CarrierClient {
  constructor({ baseUrl, attempts = 3 }) {
    this.baseUrl = baseUrl;
    this.attempts = attempts;
  }

  async request(path, init = {}) {
    let lastError;
    for (let attempt = 1; attempt <= this.attempts; attempt++) {
      try {
        const response = await fetch(`${this.baseUrl}${path}`, {
          ...init,
          headers: { 'user-agent': USER_AGENT, 'x-api-key': CARRIER_API_KEY, ...(init.headers ?? {}) },
          signal: AbortSignal.timeout(10_000),
        });
        if (response.status < 500) return response;
        lastError = new Error(`carrier responded ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      const backoffMs = 200 * 2 ** attempt + Math.random() * 250;
      await sleep(backoffMs);
    }
    throw lastError;
  }

  async createShipment(order) {
    const response = await this.request('/v2/shipments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reference: String(order._id), to: order.shipTo, parcels: order.parcels }),
    });
    if (!response.ok) throw new Error(`shipment rejected: ${response.status}`);
    return response.json();
  }

  async downloadLabel(orderId, destination) {
    const response = await this.request(`/v2/shipments/${encodeURIComponent(String(orderId))}/label.pdf`);
    if (!response.ok || !response.body) throw new Error(`label unavailable: ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
  }
}
