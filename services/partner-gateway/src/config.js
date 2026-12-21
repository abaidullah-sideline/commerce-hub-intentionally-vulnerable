import { readFileSync } from 'node:fs';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
}

const keyFile = (name) => readFileSync(new URL(`../keys/${name}`, import.meta.url));

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 4100),
  databaseUrl: required('DATABASE_URL'),
  sessionSecret: required('SESSION_SECRET'),
  sso: {
    issuer: process.env.SSO_ISSUER ?? 'https://sso.commerce-hub.test',
    clientId: process.env.SSO_CLIENT_ID ?? 'partner-gateway',
    clientSecret: required('SSO_CLIENT_SECRET'),
  },
  signingKey: keyFile('partner-signing.pem'),
  verifyKey: keyFile('partner-verify.pub.pem'),
  documentsDir: process.env.DOCUMENTS_DIR ?? '/var/lib/partner-gateway/documents',
  exportDir: process.env.EXPORT_DIR ?? '/var/lib/partner-gateway/exports',
  manifestDir: process.env.MANIFEST_DIR ?? '/var/lib/partner-gateway/manifests',
  invoiceDir: process.env.INVOICE_DIR ?? '/var/lib/partner-gateway/invoices',
  labelsDir: process.env.LABELS_DIR ?? '/var/lib/partner-gateway/labels',
  carrierBaseUrl: process.env.CARRIER_BASE_URL ?? 'https://api.carrier.commerce-hub.test',
};
