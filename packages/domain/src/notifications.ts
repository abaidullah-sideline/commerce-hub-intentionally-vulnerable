import { DomainError } from './errors.ts';
import { formatMoney } from './money.ts';

export const NOTIFICATION_TEMPLATES = [
  'welcome',
  'order_confirmed',
  'order_shipped',
  'order_delivered',
  'order_cancelled',
  'return_approved',
  'return_rejected',
  'refund_issued',
  'low_stock_alert',
] as const;
export type NotificationTemplate = (typeof NOTIFICATION_TEMPLATES)[number];

export type NotificationChannel = 'in_app' | 'email';

interface TemplateDefinition {
  subject: string;
  body: string;
  /** Payload keys that must be supplied when rendering. */
  required: readonly string[];
  /** Keys rendered as currency from minor units. */
  money?: readonly string[];
  channels: readonly NotificationChannel[];
}

const TEMPLATES: Record<NotificationTemplate, TemplateDefinition> = {
  welcome: {
    subject: 'Welcome to CommerceHub, {{firstName}}',
    body: 'Hi {{firstName}}, your account is ready. Happy shopping!',
    required: ['firstName'],
    channels: ['in_app', 'email'],
  },
  order_confirmed: {
    subject: 'Order {{orderNumber}} confirmed',
    body: 'Thanks for your order {{orderNumber}}. Total charged: {{total}}.',
    required: ['orderNumber', 'total'],
    money: ['total'],
    channels: ['in_app', 'email'],
  },
  order_shipped: {
    subject: 'Order {{orderNumber}} has shipped',
    body: 'Good news: order {{orderNumber}} is on its way via {{shippingMethod}} shipping.',
    required: ['orderNumber', 'shippingMethod'],
    channels: ['in_app', 'email'],
  },
  order_delivered: {
    subject: 'Order {{orderNumber}} delivered',
    body: 'Order {{orderNumber}} was delivered. Returns are accepted for 30 days.',
    required: ['orderNumber'],
    channels: ['in_app'],
  },
  order_cancelled: {
    subject: 'Order {{orderNumber}} cancelled',
    body: 'Order {{orderNumber}} was cancelled. Any payment authorisation has been released.',
    required: ['orderNumber'],
    channels: ['in_app', 'email'],
  },
  return_approved: {
    subject: 'Return {{returnNumber}} approved',
    body: 'Your return {{returnNumber}} was approved. Please send the items back within 14 days.',
    required: ['returnNumber'],
    channels: ['in_app', 'email'],
  },
  return_rejected: {
    subject: 'Return {{returnNumber}} could not be approved',
    body: 'We could not approve return {{returnNumber}}: {{reason}}',
    required: ['returnNumber', 'reason'],
    channels: ['in_app', 'email'],
  },
  refund_issued: {
    subject: 'Refund issued for {{returnNumber}}',
    body: 'A refund of {{amount}} for return {{returnNumber}} has been issued to your original payment method.',
    required: ['returnNumber', 'amount'],
    money: ['amount'],
    channels: ['in_app', 'email'],
  },
  low_stock_alert: {
    subject: 'Low stock: {{sku}}',
    body: 'SKU {{sku}} has {{available}} units available in {{warehouse}} (reorder point {{reorderPoint}}).',
    required: ['sku', 'available', 'warehouse', 'reorderPoint'],
    channels: ['in_app'],
  },
};

export interface RenderedNotification {
  template: NotificationTemplate;
  subject: string;
  body: string;
  channels: readonly NotificationChannel[];
}

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/** Strips control characters and collapses whitespace so payload values cannot reshape a message. */
function sanitizeValue(value: unknown): string {
  return String(value)
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

export function renderNotification(template: NotificationTemplate, payload: Record<string, unknown>): RenderedNotification {
  const def = TEMPLATES[template];
  const missing = def.required.filter((key) => payload[key] === undefined || payload[key] === null);
  if (missing.length > 0) {
    throw new DomainError('VALIDATION', `notification ${template} is missing ${missing.join(', ')}`);
  }
  const substitute = (text: string) =>
    text.replace(PLACEHOLDER, (_, key: string) => {
      const value = payload[key];
      if (def.money?.includes(key) && typeof value === 'number') return formatMoney(value);
      return sanitizeValue(value ?? '');
    });
  return { template, subject: substitute(def.subject), body: substitute(def.body), channels: def.channels };
}

/** Exponential backoff for retrying delivery: 1, 2, 4 … minutes, capped at one hour. */
export function retryDelayMs(attempt: number): number {
  const minutes = Math.min(60, 2 ** Math.max(0, attempt - 1));
  return minutes * 60 * 1000;
}
