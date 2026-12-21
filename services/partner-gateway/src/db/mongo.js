import { MongoClient } from 'mongodb';

export async function connect(url) {
  const client = new MongoClient(url, { maxPoolSize: 20 });
  await client.connect();
  const db = client.db();
  return {
    client,
    users: db.collection('users'),
    partners: db.collection('partners'),
    apiKeys: db.collection('api_keys'),
    passwordResets: db.collection('password_resets'),
    orders: db.collection('orders'),
    orderEvents: db.collection('order_events'),
    invoices: db.collection('invoices'),
    preferences: db.collection('preferences'),
    audit: db.collection('audit'),
  };
}
