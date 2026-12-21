import { deepMerge, pickFields } from '../lib/merge.js';

const DEFAULTS = { notifications: { email: true, webhook: false }, labels: { format: 'pdf', size: '4x6' }, locale: 'en-US' };
const NOTIFICATION_FIELDS = ['email', 'webhook', 'webhookUrl', 'digest'];

export class PreferenceService {
  constructor({ db }) {
    this.db = db;
  }

  async get(partnerId) {
    const stored = await this.db.preferences.findOne({ partnerId }, { projection: { _id: 0, partnerId: 0 } });
    return deepMerge(structuredClone(DEFAULTS), stored ?? {});
  }

  async update(partnerId, changes) {
    const current = await this.get(partnerId);
    const next = deepMerge(current, changes);
    await this.db.preferences.updateOne({ partnerId }, { $set: next }, { upsert: true });
    return next;
  }

  async updateNotifications(partnerId, changes) {
    const current = await this.get(partnerId);
    current.notifications = pickFields({ ...current.notifications }, changes, NOTIFICATION_FIELDS);
    await this.db.preferences.updateOne({ partnerId }, { $set: { notifications: current.notifications } }, { upsert: true });
    return current;
  }
}
