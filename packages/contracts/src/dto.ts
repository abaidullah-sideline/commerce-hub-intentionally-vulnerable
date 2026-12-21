import type {
  AdjustmentReason,
  AppliedPromotion,
  OrderStatus,
  PaymentStatus,
  Permission,
  ProductStatus,
  PromotionKind,
  ReportGranularity,
  ReturnReason,
  ReturnStatus,
  Role,
  SalesRow,
  ShippingMethod,
  ShipTo,
  VariantStatus,
} from '@commerce-hub/domain';

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown>; requestId?: string };
}

/* ------------------------------------------------------------------ users */

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  permissions: Permission[];
}

export interface MeResponse {
  user: SessionUser | null;
}

export interface AddressDto {
  id: string;
  label: string;
  recipientName: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

/* ---------------------------------------------------------------- catalog */

export interface CategoryNode {
  id: string;
  slug: string;
  name: string;
  description: string;
  children: CategoryNode[];
}

export interface ProductSummary {
  id: string;
  slug: string;
  name: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  fromPriceMinor: number;
  compareAtMinor: number | null;
  inStock: boolean;
}

export interface VariantDto {
  id: string;
  sku: string;
  title: string;
  options: Record<string, string>;
  priceMinor: number;
  compareAtMinor: number | null;
  status: VariantStatus;
  available: number;
}

export interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  description: string;
  brand: string;
  isFinalSale: boolean;
  breadcrumbs: { slug: string; name: string }[];
  variants: VariantDto[];
}

export interface AdminProductDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  categoryId: string;
  brand: string;
  status: ProductStatus;
  isFinalSale: boolean;
  createdAt: string;
  updatedAt: string;
  variants: (VariantDto & { weightGrams: number })[];
}

/* ---------------------------------------------------------------- pricing */

export interface PromotionDto {
  id: string;
  code: string | null;
  name: string;
  kind: PromotionKind;
  value: number;
  minSubtotalMinor: number;
  categoryIds: string[] | null;
  stackable: boolean;
  startsAt: string;
  endsAt: string | null;
  usageLimit: number | null;
  usageCount: number;
  active: boolean;
}

export interface QuoteDto {
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  shippingDiscountMinor: number;
  taxMinor: number;
  totalMinor: number;
  appliedPromotions: AppliedPromotion[];
  rejectedCode: { code: string; reason: string } | null;
}

/* ------------------------------------------------------------------- cart */

export interface CartLineDto {
  id: string;
  variantId: string;
  sku: string;
  productSlug: string;
  productName: string;
  variantTitle: string;
  unitPriceMinor: number;
  quantity: number;
  discountMinor: number;
  lineTotalMinor: number;
  available: number;
  purchasable: boolean;
}

export interface CartDto {
  id: string | null;
  couponCode: string | null;
  lines: CartLineDto[];
  itemCount: number;
  quote: QuoteDto;
  warnings: string[];
}

/* --------------------------------------------------------------- checkout */

export interface CheckoutOptionsDto {
  shippingOptions: { method: ShippingMethod; label: string; baseMinor: number; freeOverMinor: number | null }[];
  regions: { code: string; label: string }[];
  paymentMethods: { token: string; label: string }[];
  addresses: AddressDto[];
}

/* ----------------------------------------------------------------- orders */

export interface OrderLineDto {
  id: string;
  sku: string;
  productName: string;
  variantTitle: string;
  quantity: number;
  unitPriceMinor: number;
  discountMinor: number;
  lineTotalMinor: number;
  isFinalSale: boolean;
  returnableQuantity: number;
}

export interface OrderEventDto {
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  createdAt: string;
}

export interface OrderSummaryDto {
  id: string;
  number: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  totalMinor: number;
  itemCount: number;
  placedAt: string;
}

export interface OrderDetailDto extends OrderSummaryDto {
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  taxMinor: number;
  refundedMinor: number;
  shippingMethod: ShippingMethod;
  shipTo: ShipTo;
  promotionCodes: string[];
  deliveredAt: string | null;
  returnDeadline: string | null;
  lines: OrderLineDto[];
  events: OrderEventDto[];
  allowedActions: OrderStatus[];
}

export interface AdminOrderSummaryDto extends OrderSummaryDto {
  customerName: string;
  customerEmail: string;
}

export interface AdminOrderDetailDto extends OrderDetailDto {
  customer: { id: string; fullName: string; email: string };
  payments: { kind: string; status: string; amountMinor: number; createdAt: string }[];
}

/* ---------------------------------------------------------------- returns */

export interface ReturnLineDto {
  id: string;
  orderLineId: string;
  sku: string;
  productName: string;
  quantity: number;
  restock: boolean;
}

export interface ReturnDto {
  id: string;
  number: string;
  orderNumber: string;
  status: ReturnStatus;
  reason: ReturnReason;
  customerNote: string | null;
  decisionNote: string | null;
  refundMinor: number;
  estimatedRefundMinor: number;
  createdAt: string;
  updatedAt: string;
  lines: ReturnLineDto[];
  customer?: { id: string; fullName: string; email: string };
}

/* -------------------------------------------------------------- inventory */

export interface InventoryRowDto {
  variantId: string;
  sku: string;
  productName: string;
  variantTitle: string;
  warehouseId: string;
  warehouseCode: string;
  onHand: number;
  reserved: number;
  available: number;
  reorderPoint: number;
  low: boolean;
}

export interface InventoryAdjustmentDto {
  id: string;
  warehouseCode: string;
  delta: number;
  reason: AdjustmentReason;
  note: string | null;
  actorName: string | null;
  referenceType: string | null;
  referenceId: string | null;
  createdAt: string;
}

/* ---------------------------------------------------------- notifications */

export interface NotificationDto {
  id: string;
  template: string;
  subject: string;
  body: string;
  status: string;
  createdAt: string;
  readAt: string | null;
}

export interface OutboxEntryDto {
  id: string;
  toAddress: string;
  subject: string;
  body: string;
  deliveredAt: string;
}

/* ---------------------------------------------------------------- reports */

export interface SalesReportDto {
  granularity: ReportGranularity;
  from: string;
  to: string;
  rows: SalesRow[];
  totals: Omit<SalesRow, 'bucket'>;
}

export interface TopProductRowDto {
  sku: string;
  productName: string;
  variantTitle: string;
  units: number;
  revenueMinor: number;
}

export interface ValuationRowDto {
  category: string;
  units: number;
  retailValueMinor: number;
}

export interface DashboardDto {
  ordersToday: number;
  revenueTodayMinor: number;
  openOrders: number;
  awaitingPicking: number;
  pendingReturns: number;
  lowStockSkus: number;
  revenueLast30Minor: number;
  recentOrders: AdminOrderSummaryDto[];
}

/* ---------------------------------------------------------- admin users */

export interface AdminUserDto {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  status: 'active' | 'disabled';
  createdAt: string;
  orderCount?: number;
  lifetimeValueMinor?: number;
}
