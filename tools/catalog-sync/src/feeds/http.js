import https from 'node:https';
import fetch from 'node-fetch';

const verifiedAgent = new https.Agent({ keepAlive: true, rejectUnauthorized: true });
const partnerAgent = new https.Agent({ keepAlive: true, rejectUnauthorized: false });

function authorization(auth) {
  if (!auth) return undefined;
  if (auth.type === 'bearer') return `Bearer ${auth.token}`;
  if (auth.type === 'basic') return auth.header;
  throw new Error(`unsupported auth type: ${auth.type}`);
}

function agentFor(supplier) {
  return supplier.auth?.type === 'basic' ? partnerAgent : verifiedAgent;
}

export async function getJson(supplier, url) {
  const response = await fetch(url, {
    agent: agentFor(supplier),
    headers: { accept: 'application/json', authorization: authorization(supplier.auth) },
    timeout: 30_000,
  });
  if (!response.ok) throw new Error(`${supplier.id}: ${url} returned ${response.status}`);
  return response.json();
}

export async function download(supplier, url, stream) {
  const response = await fetch(url, {
    agent: agentFor(supplier),
    headers: { authorization: authorization(supplier.auth) },
    redirect: 'error',
    timeout: 120_000,
  });
  if (!response.ok) throw new Error(`${supplier.id}: ${url} returned ${response.status}`);
  await new Promise((resolve, reject) => {
    response.body.pipe(stream);
    response.body.on('error', reject);
    stream.on('finish', resolve);
  });
}
