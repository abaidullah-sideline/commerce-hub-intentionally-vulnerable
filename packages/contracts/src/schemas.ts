import { z } from 'zod';
import {
  ADJUSTMENT_REASONS,
  MANUAL_ADJUSTMENT_REASONS,
  MAX_LINE_QUANTITY,
  ORDER_STATUSES,
  PASSWORD_MAX_LENGTH,
  PRODUCT_STATUSES,
  PROMOTION_KINDS,
  REPORT_GRANULARITIES,
  RETURN_REASONS,
  RETURN_STATUSES,
  ROLES,
  SHIPPING_METHODS,
  SIMULATED_TAX_RATES_BPS,
  VARIANT_STATUSES,
} from '@commerce-hub/domain';

/* ------------------------------------------------------------------ shared */

const trimmed = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

export const idParam = z.string().regex(/^[a-z]{2,6}_[0-9a-z]{6,40}$/, 'invalid id');
export const slugParam = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);
export const orderNumberParam = z.string().regex(/^CH-\d{6,}$/, 'invalid order number');
export const returnNumberParam = z.string().regex(/^RMA-\d{6,}$/, 'invalid return number');

export const pagination = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const isoDateTime = z.iso.datetime({ offset: true });
const minorUnits = z.number().int().min(0).max(100_000_000);
const regionCode = z
  .string()
  .trim()
  .toUpperCase()
  .refine((r) => r in SIMULATED_TAX_RATES_BPS, 'unsupported region');

/* -------------------------------------------------------------------- auth */

export const registerRequest = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  fullName: trimmed(120),
});
export type RegisterRequest = z.infer<typeof registerRequest>;

export const loginRequest = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof loginRequest>;

export const changePasswordRequest = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  newPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

export const updateProfileRequest = z.object({ fullName: trimmed(120) });

/*
 * PATCH schemas are built from field definitions without defaults: in Zod 4
 * `.partial()` still applies `.default()` values, which would silently reset
 * fields the client did not send.
 */
const addressFields = {
  label: trimmed(40),
  recipientName: trimmed(120),
  line1: trimmed(160),
  line2: optionalText(160),
  city: trimmed(80),
  region: regionCode,
  postalCode: z.string().trim().regex(/^\d{5}$/, 'use a 5-digit postal code'),
  country: z.literal('US'),
  isDefault: z.boolean(),
};
export const addressInput = z.object({
  ...addressFields,
  label: addressFields.label.default('Home'),
  country: addressFields.country.default('US'),
  isDefault: addressFields.isDefault.default(false),
});
export type AddressInput = z.infer<typeof addressInput>;
export const addressUpdate = z.object(addressFields).partial();

/* ----------------------------------------------------------------- catalog */

export const PRODUCT_SORTS = ['relevance', 'newest', 'price_asc', 'price_desc', 'name'] as const;
export const productSearchQuery = pagination.extend({
  q: z.string().trim().max(100).optional(),
  category: slugParam.optional(),
  sort: z.enum(PRODUCT_SORTS).default('relevance'),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  pageSize: z.coerce.number().int().min(1).max(48).default(24),
});
export type ProductSearchQuery = z.infer<typeof productSearchQuery>;

const variantFields = {
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}(?:-[A-Z0-9]{1,8}){1,4}$/, 'invalid SKU format'),
  title: trimmed(60),
  options: z.record(z.string().max(20), z.string().max(40)),
  priceMinor: minorUnits,
  compareAtMinor: minorUnits.nullable(),
  weightGrams: z.number().int().min(0).max(100_000),
  status: z.enum(VARIANT_STATUSES),
};
export const variantInput = z.object({
  ...variantFields,
  options: variantFields.options.default({}),
  compareAtMinor: variantFields.compareAtMinor.default(null),
  weightGrams: variantFields.weightGrams.default(0),
  status: variantFields.status.default('active'),
});
export type VariantInput = z.infer<typeof variantInput>;
const { sku: _sku, ...variantPatchFields } = variantFields;
export const variantUpdate = z.object(variantPatchFields).partial();

const productFields = {
  name: trimmed(120),
  slug: slugParam,
  description: z.string().trim().max(5_000),
  categoryId: idParam,
  brand: trimmed(80),
  status: z.enum(PRODUCT_STATUSES),
  isFinalSale: z.boolean(),
};
export const productInput = z.object({
  ...productFields,
  slug: productFields.slug.optional(),
  description: productFields.description.default(''),
  status: productFields.status.default('draft'),
  isFinalSale: productFields.isFinalSale.default(false),
  variants: z.array(variantInput).min(1).max(30),
});
export type ProductInput = z.infer<typeof productInput>;
export const productUpdate = z.object(productFields).partial();

export const adminProductQuery = pagination.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
});

/* ----------------------------------------------------------------- pricing */

const promotionFields = {
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{4,20}$/, 'codes are 4–20 letters or digits')
    .nullable(),
  name: trimmed(80),
  kind: z.enum(PROMOTION_KINDS),
  value: z.number().int().min(0).max(10_000_000),
  minSubtotalMinor: minorUnits,
  categoryIds: z.array(idParam).max(20).nullable(),
  stackable: z.boolean(),
  startsAt: isoDateTime,
  endsAt: isoDateTime.nullable(),
  usageLimit: z.number().int().min(1).nullable(),
  active: z.boolean(),
};
export const promotionInput = z.object({
  ...promotionFields,
  code: promotionFields.code.default(null),
  minSubtotalMinor: promotionFields.minSubtotalMinor.default(0),
  categoryIds: promotionFields.categoryIds.default(null),
  stackable: promotionFields.stackable.default(true),
  endsAt: promotionFields.endsAt.default(null),
  usageLimit: promotionFields.usageLimit.default(null),
  active: promotionFields.active.default(true),
});
export type PromotionInput = z.infer<typeof promotionInput>;
export const promotionUpdate = z.object(promotionFields).partial();

/* -------------------------------------------------------------------- cart */

export const addCartLineRequest = z.object({
  variantId: idParam,
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY).default(1),
});
export const updateCartLineRequest = z.object({ quantity: z.number().int().min(0).max(MAX_LINE_QUANTITY) });
export const applyCouponRequest = z.object({ code: z.string().trim().min(1).max(40) });

/* ---------------------------------------------------------------- checkout */

export const SIMULATED_PAYMENT_TOKENS = ['sim_card_approved', 'sim_card_declined', 'sim_card_review'] as const;
export type SimulatedPaymentToken = (typeof SIMULATED_PAYMENT_TOKENS)[number];

const destination = z.union([
  z.object({ addressId: idParam }),
  z.object({ address: addressInput.omit({ label: true, isDefault: true }) }),
]);

export const checkoutQuoteRequest = z.object({
  destination,
  shippingMethod: z.enum(SHIPPING_METHODS),
});
export type CheckoutQuoteRequest = z.infer<typeof checkoutQuoteRequest>;

export const placeOrderRequest = checkoutQuoteRequest.extend({
  paymentToken: z.enum(SIMULATED_PAYMENT_TOKENS),
  /** Total the shopper confirmed; the order is rejected if re-pricing differs. */
  expectedTotalMinor: minorUnits,
});
export type PlaceOrderRequest = z.infer<typeof placeOrderRequest>;

export const idempotencyKeyHeader = z.string().regex(/^[A-Za-z0-9_-]{16,80}$/, 'invalid Idempotency-Key');

/* ------------------------------------------------------------------ orders */

export const accountOrdersQuery = pagination;
export const adminOrdersQuery = pagination.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
});
export const orderTransitionRequest = z.object({
  to: z.enum(ORDER_STATUSES),
  note: optionalText(500),
});

/* ----------------------------------------------------------------- returns */

export const createReturnRequest = z.object({
  orderNumber: orderNumberParam,
  reason: z.enum(RETURN_REASONS),
  note: optionalText(1_000),
  lines: z
    .array(z.object({ orderLineId: idParam, quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY) }))
    .min(1)
    .max(50),
});
export type CreateReturnRequest = z.infer<typeof createReturnRequest>;

export const returnDecisionRequest = z.object({
  decision: z.enum(['approve', 'reject']),
  note: optionalText(500),
});
export const receiveReturnRequest = z.object({
  lines: z.array(z.object({ returnLineId: idParam, restock: z.boolean() })).min(1).max(50),
});
export const adminReturnsQuery = pagination.extend({ status: z.enum(RETURN_STATUSES).optional() });

/* --------------------------------------------------------------- inventory */

export const inventoryQuery = pagination.extend({
  q: z.string().trim().max(100).optional(),
  warehouse: z.string().trim().max(20).optional(),
  lowOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export const inventoryAdjustmentRequest = z.object({
  variantId: idParam,
  warehouseId: idParam,
  delta: z.number().int().min(-100_000).max(100_000).refine((d) => d !== 0, 'delta cannot be zero'),
  reason: z.enum(ADJUSTMENT_REASONS).refine((r) => MANUAL_ADJUSTMENT_REASONS.includes(r), 'reason is system-only'),
  note: optionalText(500),
});
export type InventoryAdjustmentRequest = z.infer<typeof inventoryAdjustmentRequest>;

/* ---------------------------------------------------------- users/customers */

export const adminCustomersQuery = pagination.extend({ q: z.string().trim().max(100).optional() });
export const adminUsersQuery = pagination.extend({
  role: z.enum(ROLES).optional(),
  q: z.string().trim().max(100).optional(),
});
export const adminUserUpdate = z
  .object({ role: z.enum(ROLES).optional(), status: z.enum(['active', 'disabled']).optional() })
  .refine((v) => v.role !== undefined || v.status !== undefined, 'nothing to update');

/* ----------------------------------------------------------------- reports */

export const reportFormat = z.enum(['json', 'csv']).default('json');
export const salesReportQuery = z.object({
  from: isoDate,
  to: isoDate,
  granularity: z.enum(REPORT_GRANULARITIES).default('day'),
  format: reportFormat,
});
export const topProductsQuery = z.object({
  from: isoDate,
  to: isoDate,
  by: z.enum(['units', 'revenue']).default('revenue'),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  format: reportFormat,
});
export const valuationQuery = z.object({ format: reportFormat });

export const notificationsQuery = pagination.extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export const outboxQuery = pagination;
