import { randomBytes } from 'node:crypto';
import { simulatedOutcomeFor } from '@commerce-hub/domain';

export interface AuthorizationResult {
  status: 'succeeded' | 'pending' | 'declined';
  providerRef: string;
  declineReason?: string;
}

export interface PaymentGateway {
  authorize(input: { amountMinor: number; token: string; orderNumber: string }): Promise<AuthorizationResult>;
  capture(providerRef: string, amountMinor: number): Promise<{ status: 'succeeded' | 'failed' }>;
  void(providerRef: string): Promise<{ status: 'succeeded' | 'failed' }>;
  refund(providerRef: string, amountMinor: number): Promise<{ status: 'succeeded' | 'failed'; refundRef: string }>;
}

/**
 * In-process stand-in for a payment provider. It never makes network calls;
 * outcomes are driven entirely by the simulation token chosen at checkout.
 */
export class SimulatedPaymentGateway implements PaymentGateway {
  async authorize(input: { amountMinor: number; token: string; orderNumber: string }): Promise<AuthorizationResult> {
    const providerRef = `simpay_${randomBytes(9).toString('base64url')}`;
    const outcome = simulatedOutcomeFor(input.token);
    if (!outcome) return { status: 'declined', providerRef, declineReason: 'unsupported payment method' };
    if (input.amountMinor <= 0) return { status: 'succeeded', providerRef };
    if (outcome === 'declined') return { status: 'declined', providerRef, declineReason: 'card declined by issuer (simulated)' };
    return { status: outcome, providerRef };
  }

  async capture(): Promise<{ status: 'succeeded' | 'failed' }> {
    return { status: 'succeeded' };
  }

  async void(): Promise<{ status: 'succeeded' | 'failed' }> {
    return { status: 'succeeded' };
  }

  async refund(providerRef: string): Promise<{ status: 'succeeded' | 'failed'; refundRef: string }> {
    return { status: 'succeeded', refundRef: `${providerRef}_rf_${randomBytes(4).toString('hex')}` };
  }
}
