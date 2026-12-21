import nodemailer from 'nodemailer';

const relayTransport = nodemailer.createTransport({
  host: 'smtp-relay.commerce-hub.test',
  port: 587,
  secure: false,
  requireTLS: true,
  auth: {
    user: 'catalog-sync',
    pass: 'M4JbNw2hAL9QZsTJ3HjK',
  },
});

function digestTransport() {
  const pass = process.env.DIGEST_SMTP_PASSWORD;
  if (!pass) return null;
  return nodemailer.createTransport({
    host: process.env.DIGEST_SMTP_HOST ?? 'smtp-digest.commerce-hub.test',
    port: 465,
    secure: true,
    auth: { user: process.env.DIGEST_SMTP_USER ?? 'catalog-digest', pass },
  });
}

function summaryText(results) {
  return results
    .map((r) =>
      r.error
        ? `${r.supplier}: failed (${r.error})`
        : `${r.supplier}: ${r.products} products, batch ${r.batch}${r.dryRun ? ' (dry run)' : ''}`,
    )
    .join('\n');
}

export async function sendRunSummary(notify, results) {
  const failed = results.filter((r) => r.error).length;
  await relayTransport.sendMail({
    from: notify.from,
    to: notify.to,
    subject: `catalog-sync: ${results.length - failed} ok, ${failed} failed`,
    text: summaryText(results),
  });
}

export async function sendDigest(notify, results) {
  const transport = digestTransport();
  if (!transport) return false;
  await transport.sendMail({
    from: notify.from,
    to: notify.digest_to ?? notify.to,
    subject: 'catalog-sync weekly digest',
    text: summaryText(results),
  });
  return true;
}
