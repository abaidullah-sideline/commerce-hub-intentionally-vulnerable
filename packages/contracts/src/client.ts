import type { z } from 'zod';
import type {
  AddressDto,
  AdminOrderDetailDto,
  AdminOrderSummaryDto,
  AdminProductDto,
  AdminUserDto,
  ApiErrorBody,
  CartDto,
  CategoryNode,
  CheckoutOptionsDto,
  DashboardDto,
  InventoryAdjustmentDto,
  InventoryRowDto,
  MeResponse,
  NotificationDto,
  OrderDetailDto,
  OrderSummaryDto,
  OutboxEntryDto,
  Page,
  ProductDetail,
  ProductSummary,
  PromotionDto,
  QuoteDto,
  ReturnDto,
  SalesReportDto,
  SessionUser,
  TopProductRowDto,
  ValuationRowDto,
} from './dto.ts';
import type {
  AddressInput,
  CheckoutQuoteRequest,
  CreateReturnRequest,
  InventoryAdjustmentRequest,
  LoginRequest,
  PlaceOrderRequest,
  ProductInput,
  RegisterRequest,
  VariantInput,
  adminUserUpdate,
  orderTransitionRequest,
  productUpdate,
  promotionInput,
  promotionUpdate,
  receiveReturnRequest,
  returnDecisionRequest,
  variantUpdate,
} from './schemas.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, body: ApiErrorBody | null) {
    super(body?.error.message ?? `request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = body?.error.code ?? 'UNKNOWN';
    this.details = body?.error.details;
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

export interface ApiClientOptions {
  /** Absolute base URL of the API, e.g. http://127.0.0.1:4000 */
  baseUrl: string;
  /**
   * Headers sent with every request (the web server forwards the session
   * cookie here). A function is evaluated per request, so values such as the
   * CSRF token can change between calls.
   */
  headers?: Record<string, string> | (() => Record<string, string>);
  /** Called with every response so a caller can relay Set-Cookie headers. */
  onResponse?: (response: Response) => void;
  fetchImpl?: typeof fetch;
}

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
}

function toQueryString(query: Query | undefined): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

/**
 * Thin typed wrapper over the CommerceHub HTTP API. It holds no state other
 * than the headers it was constructed with, so a new instance is created per
 * incoming web request.
 */
export class ApiClient {
  private readonly options: ApiClientOptions;

  constructor(options: ApiClientOptions) {
    this.options = options;
  }

  async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const response = await this.raw(method, path, opts);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  /** Performs a request and returns the raw response (used for CSV downloads). Throws ApiError on failure. */
  async raw(method: string, path: string, opts: RequestOptions = {}): Promise<Response> {
    if (!path.startsWith('/api/')) throw new Error('API paths must start with /api/');
    const url = `${this.options.baseUrl.replace(/\/$/, '')}${path}${toQueryString(opts.query)}`;
    const base = typeof this.options.headers === 'function' ? this.options.headers() : this.options.headers;
    const headers: Record<string, string> = { accept: 'application/json', ...base, ...opts.headers };
    let body: string | undefined;
    if (opts.body !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    const doFetch = this.options.fetchImpl ?? fetch;
    const response = await doFetch(url, { method, headers, body, cache: 'no-store', redirect: 'error' });
    this.options.onResponse?.(response);
    if (!response.ok) {
      let parsed: ApiErrorBody | null = null;
      try {
        parsed = (await response.json()) as ApiErrorBody;
      } catch {
        parsed = null;
      }
      throw new ApiError(response.status, parsed);
    }
    return response;
  }

  /* auth & account */
  me = () => this.request<MeResponse>('GET', '/api/auth/me');
  register = (body: RegisterRequest) => this.request<{ user: SessionUser }>('POST', '/api/auth/register', { body });
  login = (body: LoginRequest) => this.request<{ user: SessionUser }>('POST', '/api/auth/login', { body });
  logout = () => this.request<void>('POST', '/api/auth/logout');
  updateProfile = (fullName: string) => this.request<{ user: SessionUser }>('PATCH', '/api/account/profile', { body: { fullName } });
  changePassword = (currentPassword: string, newPassword: string) =>
    this.request<void>('POST', '/api/account/password', { body: { currentPassword, newPassword } });
  addresses = () => this.request<{ items: AddressDto[] }>('GET', '/api/account/addresses');
  addAddress = (body: Partial<AddressInput>) => this.request<{ address: AddressDto }>('POST', '/api/account/addresses', { body });
  updateAddress = (id: string, body: Partial<AddressInput>) =>
    this.request<{ address: AddressDto }>('PATCH', `/api/account/addresses/${encodeURIComponent(id)}`, { body });
  deleteAddress = (id: string) => this.request<void>('DELETE', `/api/account/addresses/${encodeURIComponent(id)}`);
  myOrders = (query: { page?: number } = {}) => this.request<Page<OrderSummaryDto>>('GET', '/api/account/orders', { query });
  myOrder = (number: string) => this.request<{ order: OrderDetailDto }>('GET', `/api/account/orders/${encodeURIComponent(number)}`);
  cancelMyOrder = (number: string) =>
    this.request<{ order: OrderDetailDto }>('POST', `/api/account/orders/${encodeURIComponent(number)}/cancel`);
  myReturns = () => this.request<{ items: ReturnDto[] }>('GET', '/api/account/returns');
  requestReturn = (body: CreateReturnRequest) => this.request<{ return: ReturnDto }>('POST', '/api/account/returns', { body });
  cancelMyReturn = (number: string) =>
    this.request<{ return: ReturnDto }>('POST', `/api/account/returns/${encodeURIComponent(number)}/cancel`);
  notifications = (query: { page?: number; unreadOnly?: boolean } = {}) =>
    this.request<Page<NotificationDto> & { unread: number }>('GET', '/api/account/notifications', { query });
  markNotificationRead = (id: string) => this.request<void>('POST', `/api/account/notifications/${encodeURIComponent(id)}/read`);

  /* catalog */
  categories = () => this.request<{ categories: CategoryNode[] }>('GET', '/api/catalog/categories');
  searchProducts = (query: Query) => this.request<Page<ProductSummary>>('GET', '/api/catalog/products', { query });
  product = (slug: string) => this.request<{ product: ProductDetail }>('GET', `/api/catalog/products/${encodeURIComponent(slug)}`);

  /* cart & checkout */
  cart = () => this.request<CartDto>('GET', '/api/cart');
  addToCart = (variantId: string, quantity: number) => this.request<CartDto>('POST', '/api/cart/lines', { body: { variantId, quantity } });
  updateCartLine = (lineId: string, quantity: number) =>
    this.request<CartDto>('PATCH', `/api/cart/lines/${encodeURIComponent(lineId)}`, { body: { quantity } });
  removeCartLine = (lineId: string) => this.request<CartDto>('DELETE', `/api/cart/lines/${encodeURIComponent(lineId)}`);
  applyCoupon = (code: string) => this.request<CartDto>('PUT', '/api/cart/coupon', { body: { code } });
  removeCoupon = () => this.request<CartDto>('DELETE', '/api/cart/coupon');
  checkoutOptions = () => this.request<CheckoutOptionsDto>('GET', '/api/checkout/options');
  quote = (body: CheckoutQuoteRequest) => this.request<{ quote: QuoteDto }>('POST', '/api/checkout/quote', { body });
  placeOrder = (body: PlaceOrderRequest, idempotencyKey: string) =>
    this.request<{ order: OrderDetailDto }>('POST', '/api/checkout', { body, headers: { 'idempotency-key': idempotencyKey } });

  /* admin: catalog & pricing */
  adminProducts = (query: Query) => this.request<Page<AdminProductDto>>('GET', '/api/admin/products', { query });
  adminProduct = (id: string) => this.request<{ product: AdminProductDto }>('GET', `/api/admin/products/${encodeURIComponent(id)}`);
  createProduct = (body: ProductInput) => this.request<{ product: AdminProductDto }>('POST', '/api/admin/products', { body });
  updateProduct = (id: string, body: z.input<typeof productUpdate>) =>
    this.request<{ product: AdminProductDto }>('PATCH', `/api/admin/products/${encodeURIComponent(id)}`, { body });
  addVariant = (productId: string, body: VariantInput) =>
    this.request<{ product: AdminProductDto }>('POST', `/api/admin/products/${encodeURIComponent(productId)}/variants`, { body });
  updateVariant = (variantId: string, body: z.input<typeof variantUpdate>) =>
    this.request<{ product: AdminProductDto }>('PATCH', `/api/admin/variants/${encodeURIComponent(variantId)}`, { body });
  promotions = () => this.request<{ items: PromotionDto[] }>('GET', '/api/admin/promotions');
  createPromotion = (body: z.input<typeof promotionInput>) =>
    this.request<{ promotion: PromotionDto }>('POST', '/api/admin/promotions', { body });
  updatePromotion = (id: string, body: z.input<typeof promotionUpdate>) =>
    this.request<{ promotion: PromotionDto }>('PATCH', `/api/admin/promotions/${encodeURIComponent(id)}`, { body });

  /* admin: operations */
  dashboard = () => this.request<DashboardDto>('GET', '/api/admin/dashboard');
  inventory = (query: Query) => this.request<Page<InventoryRowDto>>('GET', '/api/admin/inventory', { query });
  inventoryHistory = (variantId: string) =>
    this.request<{ items: InventoryAdjustmentDto[] }>('GET', `/api/admin/inventory/${encodeURIComponent(variantId)}/history`);
  adjustInventory = (body: InventoryAdjustmentRequest) => this.request<{ row: InventoryRowDto }>('POST', '/api/admin/inventory/adjustments', { body });
  adminOrders = (query: Query) => this.request<Page<AdminOrderSummaryDto>>('GET', '/api/admin/orders', { query });
  adminOrder = (number: string) => this.request<{ order: AdminOrderDetailDto }>('GET', `/api/admin/orders/${encodeURIComponent(number)}`);
  transitionOrder = (number: string, body: z.input<typeof orderTransitionRequest>) =>
    this.request<{ order: AdminOrderDetailDto }>('POST', `/api/admin/orders/${encodeURIComponent(number)}/transition`, { body });
  adminReturns = (query: Query) => this.request<Page<ReturnDto>>('GET', '/api/admin/returns', { query });
  adminReturn = (number: string) => this.request<{ return: ReturnDto }>('GET', `/api/admin/returns/${encodeURIComponent(number)}`);
  decideReturn = (number: string, body: z.input<typeof returnDecisionRequest>) =>
    this.request<{ return: ReturnDto }>('POST', `/api/admin/returns/${encodeURIComponent(number)}/decision`, { body });
  receiveReturn = (number: string, body: z.input<typeof receiveReturnRequest>) =>
    this.request<{ return: ReturnDto }>('POST', `/api/admin/returns/${encodeURIComponent(number)}/receive`, { body });
  customers = (query: Query) => this.request<Page<AdminUserDto>>('GET', '/api/admin/customers', { query });
  customer = (id: string) =>
    this.request<{ customer: AdminUserDto; orders: OrderSummaryDto[]; addresses: AddressDto[] }>('GET', `/api/admin/customers/${encodeURIComponent(id)}`);
  users = (query: Query) => this.request<Page<AdminUserDto>>('GET', '/api/admin/users', { query });
  updateUser = (id: string, body: z.input<typeof adminUserUpdate>) =>
    this.request<{ user: AdminUserDto }>('PATCH', `/api/admin/users/${encodeURIComponent(id)}`, { body });
  outbox = (query: Query) => this.request<Page<OutboxEntryDto>>('GET', '/api/admin/outbox', { query });

  /* admin: reports */
  salesReport = (query: Query) => this.request<SalesReportDto>('GET', '/api/admin/reports/sales', { query });
  topProducts = (query: Query) => this.request<{ items: TopProductRowDto[] }>('GET', '/api/admin/reports/top-products', { query });
  valuation = () => this.request<{ items: ValuationRowDto[]; totalMinor: number }>('GET', '/api/admin/reports/inventory-valuation');
}


