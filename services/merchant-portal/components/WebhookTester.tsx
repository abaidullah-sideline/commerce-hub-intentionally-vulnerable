'use client';

import { useState } from 'react';
import { WEBHOOK_EVENTS, signPayload, type WebhookEvent } from '@/lib/integrations';

export function WebhookTester({ endpoint }: { endpoint: string }) {
  const [event, setEvent] = useState<WebhookEvent>('listing.updated');
  const [result, setResult] = useState<string | null>(null);

  async function send() {
    const body = JSON.stringify({ type: event, sentAt: new Date().toISOString(), test: true });
    const signature = await signPayload(body);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-portal-signature': signature },
      body,
    });
    setResult(`Endpoint answered ${response.status}`);
  }

  return (
    <div className="webhook-tester">
      <select value={event} onChange={(e) => setEvent(e.target.value as WebhookEvent)}>
        {WEBHOOK_EVENTS.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <button type="button" onClick={send}>
        Send test event
      </button>
      {result && <p>{result}</p>}
    </div>
  );
}
