import type { DatabaseSync } from 'node:sqlite';
import { newId, withTransaction } from '@commerce-hub/db';
import {
  assertLineQuantity,
  DomainError,
  isPurchasable,
  mergeCartLines,
  normalizeCouponCode,
  planAddToCart,
  type PricingLineInput,
  type ProductStatus,
  type VariantStatus,
} from '@commerce-hub/domain';
import type { CartDto, CartLineDto } from '@commerce-hub/contracts';
import type { Clock } from '../../platform/clock.ts';
import { all, one, run } from '../../platform/sql.ts';
import type { InventoryService } from '../inventory/service.ts';
import type { PricingService } from '../pricing/service.ts';
import type { RequestSession } from '../../types.d.ts';

export type CartOwner = { kind: 'user'; userId: string } | { kind: 'guest'; sessionKey: string };

interface CartRow {
  id: string;
  user_id: string | null;
  session_key: string | null;
  coupon_code: string | null;
}

export interface DetailedCartLine {
  id: string;
  variantId: string;
  sku: string;
  productId: string;
  productSlug: string;
  productName: string;
  variantTitle: string;
  categoryId: string;
  unitPriceMinor: number;
  quantity: number;
  isFinalSale: boolean;
  productStatus: ProductStatus;
  variantStatus: VariantStatus;
}

export function cartOwnerOf(session: RequestSession): CartOwner {
  return session.user ? { kind: 'user', userId: session.user.id } : { kind: 'guest', sessionKey: session.idHash };
}

export function cartOwnerFor(session: RequestSession | null): CartOwner | null {
  return session ? cartOwnerOf(session) : null;
}

const EMPTY_QUOTE = {
  subtotalMinor: 0,
  discountMinor: 0,
  shippingMinor: 0,
  shippingDiscountMinor: 0,
  taxMinor: 0,
  totalMinor: 0,
  appliedPromotions: [],
  rejectedCode: null,
};

export class CartService {
  private readonly db: DatabaseSync;
  private readonly pricing: PricingService;
  private readonly inventory: InventoryService;
  private readonly clock: Clock;

  constructor(db: DatabaseSync, pricing: PricingService, inventory: InventoryService, clock: Clock) {
    this.db = db;
    this.pricing = pricing;
    this.inventory = inventory;
    this.clock = clock;
  }

  private find(owner: CartOwner): CartRow | undefined {
    return owner.kind === 'user'
      ? one<CartRow>(this.db, 'SELECT id, user_id, session_key, coupon_code FROM carts WHERE user_id = ?', owner.userId)
      : one<CartRow>(this.db, 'SELECT id, user_id, session_key, coupon_code FROM carts WHERE session_key = ?', owner.sessionKey);
  }

  private getOrCreate(owner: CartOwner): CartRow {
    const existing = this.find(owner);
    if (existing) return existing;
    const now = this.clock.now().toISOString();
    const row: CartRow = {
      id: newId('cart'),
      user_id: owner.kind === 'user' ? owner.userId : null,
      session_key: owner.kind === 'guest' ? owner.sessionKey : null,
      coupon_code: null,
    };
    run(this.db, 'INSERT INTO carts (id, user_id, session_key, coupon_code, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?)', row.id, row.user_id, row.session_key, now, now);
    return row;
  }

  private touch(cartId: string): void {
    run(this.db, 'UPDATE carts SET updated_at = ? WHERE id = ?', this.clock.now().toISOString(), cartId);
  }

  lines(cartId: string): DetailedCartLine[] {
    return all<{
      id: string; variant_id: string; sku: string; product_id: string; slug: string; product_name: string; variant_title: string;
      category_id: string; price_minor: number; quantity: number; is_final_sale: number; product_status: ProductStatus; variant_status: VariantStatus;
    }>(
      this.db,
      `SELECT cl.id, cl.variant_id, v.sku, p.id AS product_id, p.slug, p.name AS product_name, v.title AS variant_title, p.category_id,
              v.price_minor, cl.quantity, p.is_final_sale, p.status AS product_status, v.status AS variant_status
         FROM cart_lines cl
         JOIN variants v ON v.id = cl.variant_id
         JOIN products p ON p.id = v.product_id
        WHERE cl.cart_id = ?
        ORDER BY cl.added_at, cl.id`,
      cartId,
    ).map((r) => ({
      id: r.id,
      variantId: r.variant_id,
      sku: r.sku,
      productId: r.product_id,
      productSlug: r.slug,
      productName: r.product_name,
      variantTitle: r.variant_title,
      categoryId: r.category_id,
      unitPriceMinor: r.price_minor,
      quantity: r.quantity,
      isFinalSale: r.is_final_sale === 1,
      productStatus: r.product_status,
      variantStatus: r.variant_status,
    }));
  }

  view(owner: CartOwner | null): CartDto {
    const cart = owner ? this.find(owner) : undefined;
    if (!cart) return { id: null, couponCode: null, lines: [], itemCount: 0, quote: EMPTY_QUOTE, warnings: [] };
    const lines = this.lines(cart.id);
    const availability = this.inventory.availableByVariant(lines.map((l) => l.variantId));
    const warnings: string[] = [];
    const purchasable = lines.filter((l) => {
      const ok = isPurchasable({ status: l.productStatus }, { status: l.variantStatus });
      if (!ok) warnings.push(`${l.productName} (${l.variantTitle}) is no longer available and will not be ordered.`);
      else if ((availability.get(l.variantId) ?? 0) < l.quantity) warnings.push(`Only ${availability.get(l.variantId) ?? 0} of ${l.productName} (${l.variantTitle}) left in stock.`);
      return ok;
    });
    const quote = this.pricing.quote({ lines: purchasable.map(toPricingLine), couponCode: cart.coupon_code, shippingMethod: null, region: null });
    const priced = new Map(quote.lines.map((l) => [l.lineId, l]));
    const dtoLines: CartLineDto[] = lines.map((l) => {
      const p = priced.get(l.id);
      return {
        id: l.id,
        variantId: l.variantId,
        sku: l.sku,
        productSlug: l.productSlug,
        productName: l.productName,
        variantTitle: l.variantTitle,
        unitPriceMinor: l.unitPriceMinor,
        quantity: l.quantity,
        discountMinor: p?.discountMinor ?? 0,
        lineTotalMinor: p?.totalMinor ?? 0,
        available: availability.get(l.variantId) ?? 0,
        purchasable: p !== undefined,
      };
    });
    if (quote.rejectedCode) warnings.push(`Code ${quote.rejectedCode.code}: ${quote.rejectedCode.reason}.`);
    const { lines: _ignored, ...totals } = quote;
    return {
      id: cart.id,
      couponCode: cart.coupon_code,
      lines: dtoLines,
      itemCount: lines.reduce((n, l) => n + l.quantity, 0),
      quote: totals,
      warnings,
    };
  }

  add(owner: CartOwner, variantId: string, quantity: number): CartDto {
    withTransaction(this.db, () => {
      const variant = one<{ variant_status: VariantStatus; product_status: ProductStatus }>(
        this.db,
        'SELECT v.status AS variant_status, p.status AS product_status FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?',
        variantId,
      );
      if (!variant || !isPurchasable({ status: variant.product_status }, { status: variant.variant_status })) {
        throw new DomainError('NOT_FOUND', 'this item is not available');
      }
      const cart = this.getOrCreate(owner);
      const existing = all<{ id: string; variant_id: string; quantity: number }>(this.db, 'SELECT id, variant_id, quantity FROM cart_lines WHERE cart_id = ?', cart.id);
      const plan = planAddToCart(existing.map((l) => ({ id: l.id, variantId: l.variant_id, quantity: l.quantity })), variantId, quantity);
      const target = plan.quantity;
      const stock = this.inventory.availableByVariant([variantId]).get(variantId) ?? 0;
      if (target > stock) {
        throw new DomainError('INSUFFICIENT_STOCK', stock > 0 ? `only ${stock} left in stock` : 'this item is out of stock', { available: stock });
      }
      if (plan.kind === 'update') {
        run(this.db, 'UPDATE cart_lines SET quantity = ? WHERE id = ? AND cart_id = ?', plan.quantity, plan.lineId, cart.id);
      } else {
        run(this.db, 'INSERT INTO cart_lines (id, cart_id, variant_id, quantity, added_at) VALUES (?, ?, ?, ?, ?)', newId('cln'), cart.id, variantId, plan.quantity, this.clock.now().toISOString());
      }
      this.touch(cart.id);
    });
    return this.view(owner);
  }

  /** Sets a line's quantity; zero removes it. Lines are always looked up within the owner's cart. */
  update(owner: CartOwner, lineId: string, quantity: number): CartDto {
    const cart = this.find(owner);
    if (!cart) throw new DomainError('NOT_FOUND', 'cart line not found');
    if (quantity === 0) return this.remove(owner, lineId);
    assertLineQuantity(quantity);
    const line = one<{ variant_id: string }>(this.db, 'SELECT variant_id FROM cart_lines WHERE id = ? AND cart_id = ?', lineId, cart.id);
    if (!line) throw new DomainError('NOT_FOUND', 'cart line not found');
    const stock = this.inventory.availableByVariant([line.variant_id]).get(line.variant_id) ?? 0;
    if (quantity > stock) throw new DomainError('INSUFFICIENT_STOCK', `only ${stock} left in stock`, { available: stock });
    run(this.db, 'UPDATE cart_lines SET quantity = ? WHERE id = ? AND cart_id = ?', quantity, lineId, cart.id);
    this.touch(cart.id);
    return this.view(owner);
  }

  remove(owner: CartOwner, lineId: string): CartDto {
    const cart = this.find(owner);
    const removed = cart ? run(this.db, 'DELETE FROM cart_lines WHERE id = ? AND cart_id = ?', lineId, cart.id) : 0;
    if (removed === 0) throw new DomainError('NOT_FOUND', 'cart line not found');
    this.touch((cart as CartRow).id);
    return this.view(owner);
  }

  applyCoupon(owner: CartOwner, code: string): CartDto {
    const cart = this.find(owner);
    if (!cart) throw new DomainError('VALIDATION', 'add items to your cart before applying a code');
    const normalized = normalizeCouponCode(code);
    const lines = this.lines(cart.id).filter((l) => isPurchasable({ status: l.productStatus }, { status: l.variantStatus }));
    const quote = this.pricing.quote({ lines: lines.map(toPricingLine), couponCode: normalized, shippingMethod: null, region: null });
    // A free-shipping code legitimately saves nothing until shipping is chosen, so only explicit rejections fail here.
    if (quote.rejectedCode) throw new DomainError('VALIDATION', `code ${normalized} cannot be applied: ${quote.rejectedCode.reason}`);
    run(this.db, 'UPDATE carts SET coupon_code = ?, updated_at = ? WHERE id = ?', normalized, this.clock.now().toISOString(), cart.id);
    return this.view(owner);
  }

  removeCoupon(owner: CartOwner): CartDto {
    const cart = this.find(owner);
    if (cart) run(this.db, 'UPDATE carts SET coupon_code = NULL, updated_at = ? WHERE id = ?', this.clock.now().toISOString(), cart.id);
    return this.view(owner);
  }

  /** Moves a guest cart into the signed-in customer's cart after login or registration. */
  mergeGuestCart(previousSessionKey: string, userId: string): string[] {
    return withTransaction(this.db, () => {
      const guest = this.find({ kind: 'guest', sessionKey: previousSessionKey });
      if (!guest) return [];
      const guestLines = all<{ id: string; variant_id: string; quantity: number }>(this.db, 'SELECT id, variant_id, quantity FROM cart_lines WHERE cart_id = ?', guest.id);
      const destination = this.getOrCreate({ kind: 'user', userId });
      const destLines = all<{ id: string; variant_id: string; quantity: number }>(this.db, 'SELECT id, variant_id, quantity FROM cart_lines WHERE cart_id = ?', destination.id);
      const merged = mergeCartLines(
        destLines.map((l) => ({ id: l.id, variantId: l.variant_id, quantity: l.quantity })),
        guestLines.map((l) => ({ id: l.id, variantId: l.variant_id, quantity: l.quantity })),
      );
      const now = this.clock.now().toISOString();
      for (const [variantId, quantity] of merged.quantities) {
        const existing = destLines.find((l) => l.variant_id === variantId);
        if (existing) run(this.db, 'UPDATE cart_lines SET quantity = ? WHERE id = ?', quantity, existing.id);
        else run(this.db, 'INSERT INTO cart_lines (id, cart_id, variant_id, quantity, added_at) VALUES (?, ?, ?, ?, ?)', newId('cln'), destination.id, variantId, quantity, now);
      }
      if (!destination.coupon_code && guest.coupon_code) {
        run(this.db, 'UPDATE carts SET coupon_code = ? WHERE id = ?', guest.coupon_code, destination.id);
      }
      run(this.db, 'DELETE FROM carts WHERE id = ?', guest.id);
      this.touch(destination.id);
      return merged.dropped;
    });
  }

  /** The signed-in customer's cart for checkout, or throws if it is empty. */
  checkoutCart(userId: string): { cartId: string; couponCode: string | null; lines: DetailedCartLine[] } {
    const cart = this.find({ kind: 'user', userId });
    const lines = cart ? this.lines(cart.id).filter((l) => isPurchasable({ status: l.productStatus }, { status: l.variantStatus })) : [];
    if (!cart || lines.length === 0) throw new DomainError('VALIDATION', 'your cart is empty');
    return { cartId: cart.id, couponCode: cart.coupon_code, lines };
  }

  clear(cartId: string): void {
    run(this.db, 'DELETE FROM cart_lines WHERE cart_id = ?', cartId);
    run(this.db, 'UPDATE carts SET coupon_code = NULL, updated_at = ? WHERE id = ?', this.clock.now().toISOString(), cartId);
  }

  /** Puts lines back after a declined payment so the shopper can retry with another method. */
  restore(userId: string, lines: readonly { variantId: string; quantity: number }[], couponCode: string | null): void {
    const cart = this.getOrCreate({ kind: 'user', userId });
    const now = this.clock.now().toISOString();
    for (const l of lines) {
      run(
        this.db,
        `INSERT INTO cart_lines (id, cart_id, variant_id, quantity, added_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (cart_id, variant_id) DO UPDATE SET quantity = MIN(20, quantity + excluded.quantity)`,
        newId('cln'),
        cart.id,
        l.variantId,
        l.quantity,
        now,
      );
    }
    if (couponCode) run(this.db, 'UPDATE carts SET coupon_code = ? WHERE id = ?', couponCode, cart.id);
  }
}

export function toPricingLine(l: DetailedCartLine): PricingLineInput {
  return { lineId: l.id, variantId: l.variantId, categoryId: l.categoryId, unitPriceMinor: l.unitPriceMinor, quantity: l.quantity };
}
