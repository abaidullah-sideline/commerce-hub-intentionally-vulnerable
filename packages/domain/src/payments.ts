/**
 * Rules of the simulated payment provider ("SimPay"). No card data is ever
 * accepted: shoppers choose one of a fixed set of simulation tokens that
 * deterministically drive the outcome.
 */
export const SIMULATED_PAYMENT_METHODS = [
  { token: 'sim_card_approved', label: 'Test card – approved', outcome: 'succeeded' },
  { token: 'sim_card_declined', label: 'Test card – declined', outcome: 'declined' },
  { token: 'sim_card_review', label: 'Test card – held for review', outcome: 'pending' },
] as const;

export type SimulatedAuthorizationOutcome = (typeof SIMULATED_PAYMENT_METHODS)[number]['outcome'];

export function simulatedOutcomeFor(token: string): SimulatedAuthorizationOutcome | null {
  return SIMULATED_PAYMENT_METHODS.find((m) => m.token === token)?.outcome ?? null;
}

/** How long a "review" authorisation stays pending before the simulated provider decides. */
export const SIMULATED_REVIEW_DELAY_MS = 2 * 60 * 1000;

/**
 * Deterministic review decision for a pending authorisation: roughly nine in
 * ten are approved, keyed on the provider reference so retries agree.
 */
export function simulatedReviewDecision(providerRef: string): 'succeeded' | 'declined' {
  let hash = 0;
  for (let i = 0; i < providerRef.length; i += 1) hash = (hash * 31 + providerRef.charCodeAt(i)) >>> 0;
  return hash % 10 === 0 ? 'declined' : 'succeeded';
}
