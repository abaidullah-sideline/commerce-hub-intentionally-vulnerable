import { DomainError } from './errors.ts';

export const ORDER_STATUSES = ['pending_payment', 'paid', 'picking', 'shipped', 'delivered', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'authorized',
  'captured',
  'partially_refunded',
  'refunded',
  'voided',
  'failed',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Who is asking for a transition. `system` covers background jobs and payment callbacks. */
export type TransitionActor = 'customer' | 'staff' | 'system';

interface TransitionRule {
  to: OrderStatus;
  actors: readonly TransitionActor[];
}

const ORDER_TRANSITIONS: Record<OrderStatus, readonly TransitionRule[]> = {
  pending_payment: [
    { to: 'paid', actors: ['system'] },
    { to: 'cancelled', actors: ['customer', 'staff', 'system'] },
  ],
  paid: [
    { to: 'picking', actors: ['staff'] },
    { to: 'cancelled', actors: ['customer', 'staff'] },
  ],
  picking: [
    { to: 'shipped', actors: ['staff'] },
    { to: 'cancelled', actors: ['staff'] },
  ],
  shipped: [{ to: 'delivered', actors: ['staff', 'system'] }],
  delivered: [],
  cancelled: [],
};

export function allowedTransitions(from: OrderStatus, actor: TransitionActor): OrderStatus[] {
  return ORDER_TRANSITIONS[from].filter((r) => r.actors.includes(actor)).map((r) => r.to);
}

export function canTransition(from: OrderStatus, to: OrderStatus, actor: TransitionActor): boolean {
  return allowedTransitions(from, actor).includes(to);
}

export function assertOrderTransition(from: OrderStatus, to: OrderStatus, actor: TransitionActor): void {
  if (!canTransition(from, to, actor)) {
    throw new DomainError('INVALID_TRANSITION', `order cannot move from ${from} to ${to}`, { from, to });
  }
}

/** Stock reserved for an order is released on cancellation unless it has already left the warehouse. */
export function releasesReservation(from: OrderStatus, to: OrderStatus): boolean {
  return to === 'cancelled' && (from === 'pending_payment' || from === 'paid' || from === 'picking');
}

/** Shipping converts a reservation into an on-hand decrement. */
export function consumesReservation(to: OrderStatus): boolean {
  return to === 'shipped';
}

/** What must happen to the payment when an order moves into `to`. */
export function paymentEffectOf(to: OrderStatus, payment: PaymentStatus): 'capture' | 'void' | 'refund' | 'none' {
  if (to === 'shipped' && payment === 'authorized') return 'capture';
  if (to === 'cancelled' && payment === 'authorized') return 'void';
  if (to === 'cancelled' && payment === 'captured') return 'refund';
  return 'none';
}

export const TRACKING_EVENT_TYPES = [
  'label_created',
  'picked_up',
  'in_transit',
  'out_for_delivery',
  'delivered',
] as const;
export type TrackingEventType = (typeof TRACKING_EVENT_TYPES)[number];

/** The next simulated carrier scan for a shipment, or null once delivered. */
export function nextTrackingEvent(last: TrackingEventType | null): TrackingEventType | null {
  if (last === null) return 'label_created';
  const index = TRACKING_EVENT_TYPES.indexOf(last);
  return TRACKING_EVENT_TYPES[index + 1] ?? null;
}

const ORDER_NUMBER_PATTERN = /^CH-\d{6,}$/;

export function formatOrderNumber(sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new DomainError('VALIDATION', 'invalid order sequence');
  return `CH-${String(sequence + 100_000).padStart(6, '0')}`;
}

export function isOrderNumber(value: string): boolean {
  return ORDER_NUMBER_PATTERN.test(value);
}

export interface ShipTo {
  recipientName: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: string;
}
