import { randomBytes } from 'node:crypto';
import {
  computeRefund,
  formatOrderNumber,
  formatReturnNumber,
  priceLines,
  RETURN_REASONS,
  slugify,
} from '@commerce-hub/domain';
import { withTransaction } from '../connection.js';
import { DEFAULT_SCRYPT_PARAMS, hashPassword } from '../password.js';
import { SeededRandom } from './random.js';
import {
  ADJECTIVES,
  BRANDS,
  CITIES,
  COLORS,
  FIRST_NAMES,
  LAST_NAMES,
  SIZES,
  STREET_TYPES,
  STREETS,
  TAXONOMY,
} from './vocabulary.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * @typedef {object} SeedOptions
 * @property {number} [seed]            PRNG seed; the same seed yields the same dataset.
 * @property {Date} [now]               Anchor for relative dates (order history ends here).
 * @property {number} [customers]
 * @property {number} [orders]
 * @property {number} [historyDays]
 * @property {string} [demoPassword]    Password for the demo accounts; random if omitted.
 * @property {{ logN: number, r: number, p: number }} [hashParams]
 */

/**
 * @typedef {object} SeedSummary
 * @property {Record<string, number>} counts
 * @property {{ email: string, role: string }[]} demoAccounts
 * @property {string} demoPassword
 */

export const DEMO_ACCOUNTS = [
  { email: 'shopper@commerce-hub.test', fullName: 'Demo Shopper', role: 'customer' },
  { email: 'support@commerce-hub.test', fullName: 'Demo Support Agent', role: 'support' },
  { email: 'merch@commerce-hub.test', fullName: 'Demo Merchandiser', role: 'merchandiser' },
  { email: 'ops@commerce-hub.test', fullName: 'Demo Operations Admin', role: 'ops_admin' },
];

/**
 * Populates an empty, migrated database with a coherent synthetic dataset:
 * catalogue, stock, promotions, customers, order history (with payments,
 * events and returns) and a few notifications. Everything is fabricated.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {SeedOptions} [options]
 * @returns {Promise<SeedSummary>}
 */
export async function seedDatabase(db, options = {}) {
  const rng = new SeededRandom(options.seed ?? 20_261_221);
  const now = options.now ?? new Date();
  const customerCount = options.customers ?? 150;
  const orderCount = options.orders ?? 600;
  const historyDays = options.historyDays ?? 180;
  const demoPassword = options.demoPassword ?? randomBytes(12).toString('base64url');
  const hashParams = options.hashParams ?? DEFAULT_SCRYPT_PARAMS;

  const existing = /** @type {{ n: number }} */ (db.prepare('SELECT COUNT(*) AS n FROM users').get());
  if (existing.n > 0) throw new Error('database already contains data; run db:reset to start over');

  const demoHash = await hashPassword(demoPassword, hashParams);

  /** @type {Map<string, number>} */
  const counters = new Map();
  /** @param {string} prefix */
  const id = (prefix) => {
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    return `${prefix}_seed${String(n).padStart(6, '0')}`;
  };
  /** @param {number} ms */
  const iso = (ms) => new Date(ms).toISOString();
  const nowMs = now.getTime();

  const counts = /** @type {Record<string, number>} */ ({});
  /** @param {string} key */
  const bump = (key, by = 1) => {
    counts[key] = (counts[key] ?? 0) + by;
  };

  withTransaction(db, () => {
    // --- Warehouses -------------------------------------------------------
    const warehouses = [
      { id: id('wh'), code: 'EAST-1', name: 'Port Ember Fulfilment', region: 'ER', priority: 10 },
      { id: id('wh'), code: 'WEST-1', name: 'Cinder Ridge Fulfilment', region: 'WR', priority: 20 },
      { id: id('wh'), code: 'CENT-1', name: 'Midvale Overflow', region: 'CR', priority: 30 },
    ];
    const insertWarehouse = db.prepare('INSERT INTO warehouses (id, code, name, region, priority) VALUES (?, ?, ?, ?, ?)');
    for (const w of warehouses) insertWarehouse.run(w.id, w.code, w.name, w.region, w.priority);
    bump('warehouses', warehouses.length);

    // --- Categories -------------------------------------------------------
    const insertCategory = db.prepare(
      'INSERT INTO categories (id, slug, name, description, parent_id, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    );
    /** @type {{ id: string, parentId: string, def: (typeof TAXONOMY)[number]['children'][number] }[]} */
    const leaves = [];
    /** @type {Map<string, string[]>} */
    const ancestry = new Map();
    /** @type {Map<string, string>} */
    const topLevelIds = new Map();
    TAXONOMY.forEach((top, i) => {
      const topId = id('cat');
      topLevelIds.set(top.slug, topId);
      insertCategory.run(topId, top.slug, top.name, `${top.name} for everyday life.`, null, i);
      ancestry.set(topId, [topId]);
      top.children.forEach((child, j) => {
        const childId = id('cat');
        insertCategory.run(childId, child.slug, child.name, `Browse our ${child.name.toLowerCase()}.`, topId, j);
        leaves.push({ id: childId, parentId: topId, def: child });
        ancestry.set(childId, [childId, topId]);
      });
    });
    bump('categories', ancestry.size);

    // --- Products, variants and stock --------------------------------------
    const insertProduct = db.prepare(`INSERT INTO products
      (id, slug, name, description, category_id, brand, status, is_final_sale, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertVariant = db.prepare(`INSERT INTO variants
      (id, product_id, sku, title, options_json, price_minor, compare_at_minor, weight_grams, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertStock = db.prepare(
      'INSERT INTO stock_levels (variant_id, warehouse_id, on_hand, reserved, reorder_point) VALUES (?, ?, ?, 0, ?)',
    );

    /** @type {{ id: string, productId: string, productName: string, title: string, sku: string, priceMinor: number, categoryId: string, finalSale: boolean, active: boolean }[]} */
    const variants = [];
    const usedSlugs = new Set();
    let skuCounter = 1000;
    for (const leaf of leaves) {
      for (const noun of leaf.def.nouns) {
        const adjectives = rng.sample(ADJECTIVES, 3);
        for (const adjective of adjectives) {
          const name = `${adjective} ${noun}`;
          let slug = slugify(name);
          while (usedSlugs.has(slug)) slug = `${slugify(name)}-${rng.int(2, 99)}`;
          usedSlugs.add(slug);
          const productId = id('prd');
          const status = rng.weighted([['active', 90], ['draft', 6], ['archived', 4]]);
          const finalSale = rng.chance(0.08);
          const createdMs = nowMs - rng.int(200, 400) * DAY_MS;
          const brand = rng.pick(BRANDS);
          insertProduct.run(
            productId,
            slug,
            name,
            `The ${name.toLowerCase()} from ${brand}: thoughtfully made and built to last.`,
            leaf.id,
            brand,
            status,
            finalSale ? 1 : 0,
            iso(createdMs),
            iso(createdMs),
          );
          bump('products');

          const [low = 1000, high = 5000] = leaf.def.price;
          const basePrice = Math.round(rng.int(low, high) / 100) * 100 - 1;
          const options =
            leaf.def.axis === 'size'
              ? rng.sample(SIZES, rng.int(2, 4)).map((v) => ({ title: v, opts: { size: v } }))
              : leaf.def.axis === 'color'
                ? rng.sample(COLORS, rng.int(1, 3)).map((v) => ({ title: v, opts: { color: v } }))
                : [{ title: 'Default', opts: {} }];
          for (const option of options) {
            const variantId = id('var');
            skuCounter += 1;
            const sku = `${leaf.def.slug.slice(0, 3).toUpperCase()}-${skuCounter}${option.title === 'Default' ? '' : `-${option.title.toUpperCase().slice(0, 4)}`}`;
            const onSale = rng.chance(0.15);
            const variantActive = rng.chance(0.95);
            insertVariant.run(
              variantId,
              productId,
              sku,
              option.title,
              JSON.stringify(option.opts),
              basePrice,
              onSale ? basePrice + rng.int(5, 30) * 100 : null,
              rng.int(80, 2500),
              variantActive ? 'active' : 'inactive',
            );
            bump('variants');
            for (const w of warehouses) {
              if (w.code === 'CENT-1' && rng.chance(0.5)) continue;
              insertStock.run(variantId, w.id, rng.int(0, 160), rng.int(3, 12));
              bump('stock_levels');
            }
            variants.push({
              id: variantId,
              productId,
              productName: name,
              title: option.title,
              sku,
              priceMinor: basePrice,
              categoryId: leaf.id,
              finalSale,
              active: status === 'active' && variantActive,
            });
          }
        }
      }
    }

    // --- Promotions --------------------------------------------------------
    const outdoors = topLevelIds.get('outdoors');
    const insertPromotion = db.prepare(`INSERT INTO promotions
      (id, code, name, kind, value, min_subtotal_minor, category_ids_json, stackable, starts_at, ends_at, usage_limit, usage_count, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const yearAgo = iso(nowMs - 365 * DAY_MS);
    /** @type {import('@commerce-hub/domain').Promotion[]} */
    const promotions = [
      { id: id('promo'), code: null, name: 'Outdoors season 5% off', kind: 'percent_off', value: 500, minSubtotalMinor: 0, categoryIds: outdoors ? [outdoors] : null, stackable: true, startsAt: yearAgo, endsAt: iso(nowMs + 60 * DAY_MS), usageLimit: null, usageCount: 0, active: true },
      { id: id('promo'), code: 'WELCOME10', name: 'Welcome 10% off', kind: 'percent_off', value: 1000, minSubtotalMinor: 3000, categoryIds: null, stackable: true, startsAt: yearAgo, endsAt: null, usageLimit: null, usageCount: 0, active: true },
      { id: id('promo'), code: 'SHIPFREE', name: 'Free standard shipping', kind: 'free_shipping', value: 0, minSubtotalMinor: 4000, categoryIds: null, stackable: true, startsAt: yearAgo, endsAt: null, usageLimit: 5000, usageCount: 0, active: true },
      { id: id('promo'), code: 'BIGBASKET', name: '$20 off orders over $150', kind: 'amount_off', value: 2000, minSubtotalMinor: 15000, categoryIds: null, stackable: false, startsAt: yearAgo, endsAt: null, usageLimit: null, usageCount: 0, active: true },
      { id: id('promo'), code: 'SPRINGFLASH', name: 'Spring flash sale (ended)', kind: 'percent_off', value: 2000, minSubtotalMinor: 0, categoryIds: null, stackable: false, startsAt: yearAgo, endsAt: iso(nowMs - 200 * DAY_MS), usageLimit: null, usageCount: 0, active: true },
    ];

    // --- Users and addresses ------------------------------------------------
    const insertUser = db.prepare(`INSERT INTO users
      (id, email, password_hash, full_name, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`);
    const insertAddress = db.prepare(`INSERT INTO addresses
      (id, user_id, label, recipient_name, line1, line2, city, region, postal_code, country, is_default, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'US', ?, ?)`);

    /** @type {{ id: string, name: string, address: { recipientName: string, line1: string, line2: string | null, city: string, region: string, postalCode: string, country: string } }[]} */
    const customers = [];
    const makeAddress = (/** @type {string} */ userId, /** @type {string} */ recipient, /** @type {string} */ createdAt, isDefault = true) => {
      const [city, region] = rng.pick(CITIES);
      const address = {
        recipientName: recipient,
        line1: `${rng.int(10, 9899)} ${rng.pick(STREETS)} ${rng.pick(STREET_TYPES)}`,
        line2: rng.chance(0.2) ? `Unit ${rng.int(1, 40)}` : null,
        city: /** @type {string} */ (city),
        region: /** @type {string} */ (region),
        postalCode: String(rng.int(10000, 99999)),
        country: 'US',
      };
      insertAddress.run(id('adr'), userId, isDefault ? 'Home' : 'Work', recipient, address.line1, address.line2, address.city, address.region, address.postalCode, isDefault ? 1 : 0, createdAt);
      bump('addresses');
      return address;
    };

    for (const demo of DEMO_ACCOUNTS) {
      const userId = id('usr');
      const created = iso(nowMs - 400 * DAY_MS);
      insertUser.run(userId, demo.email, demoHash, demo.fullName, demo.role, created, created);
      bump('users');
      if (demo.role === 'customer') {
        customers.push({ id: userId, name: demo.fullName, address: makeAddress(userId, demo.fullName, created) });
      }
    }
    const usedEmails = new Set(DEMO_ACCOUNTS.map((d) => d.email));
    for (let i = 0; i < customerCount; i += 1) {
      const first = rng.pick(FIRST_NAMES);
      const last = rng.pick(LAST_NAMES);
      let email = `${first}.${last}`.toLowerCase() + '@example.test';
      while (usedEmails.has(email)) email = `${first}.${last}${rng.int(2, 999)}`.toLowerCase() + '@example.test';
      usedEmails.add(email);
      const userId = id('usr');
      const created = iso(nowMs - rng.int(historyDays, historyDays + 200) * DAY_MS);
      // Imported customers have no password until they complete a reset; only demo accounts can sign in.
      insertUser.run(userId, email, null, `${first} ${last}`, 'customer', created, created);
      bump('users');
      const address = makeAddress(userId, `${first} ${last}`, created);
      if (rng.chance(0.25)) makeAddress(userId, `${first} ${last}`, created, false);
      customers.push({ id: userId, name: `${first} ${last}`, address });
    }

    // --- Order history ---------------------------------------------------------
    const insertOrder = db.prepare(`INSERT INTO orders
      (id, number, user_id, status, payment_status, currency, subtotal_minor, discount_minor, shipping_minor, tax_minor, total_minor,
       refunded_minor, shipping_method, ship_to_json, promotion_codes, placed_at, updated_at, delivered_at)
      VALUES (?, ?, ?, ?, ?, 'USD', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`);
    const insertLine = db.prepare(`INSERT INTO order_lines
      (id, order_id, variant_id, warehouse_id, sku, product_name, variant_title, is_final_sale, quantity, unit_price_minor, discount_minor, line_total_minor)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insertEvent = db.prepare(`INSERT INTO order_events
      (id, order_id, type, from_status, to_status, note, actor_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`);
    const insertPayment = db.prepare(`INSERT INTO payments
      (id, order_id, provider_ref, kind, status, amount_minor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const reserveStock = db.prepare(`UPDATE stock_levels SET reserved = reserved + ?
      WHERE variant_id = ? AND warehouse_id = ? AND on_hand - reserved >= ?`);
    const stockFor = db.prepare('SELECT warehouse_id FROM stock_levels WHERE variant_id = ? ORDER BY on_hand DESC LIMIT 1');
    const bumpPromo = db.prepare('UPDATE promotions SET usage_count = usage_count + 1 WHERE code = ?');
    const setSequence = db.prepare('UPDATE order_sequence SET value = ? WHERE id = 1');

    for (const p of promotions) {
      insertPromotion.run(p.id, p.code, p.name, p.kind, p.value, p.minSubtotalMinor, p.categoryIds ? JSON.stringify(p.categoryIds) : null, p.stackable ? 1 : 0, p.startsAt, p.endsAt, p.usageLimit, p.usageCount, p.active ? 1 : 0, yearAgo);
    }
    bump('promotions', promotions.length);

    const sellable = variants.filter((v) => v.active);
    /** @type {{ orderId: string, userId: string, deliveredMs: number, order: import('@commerce-hub/domain').ReturnableOrder, lineIds: string[] }[]} */
    const delivered = [];
    // Order ages are skewed towards the recent past (a growing store), so open orders and recent reports have volume.
    const historyMinutes = historyDays * 24 * 60;
    const placedTimes = Array.from({ length: orderCount }, () => nowMs - Math.floor(historyMinutes * rng.next() ** 1.8) * 60 * 1000).sort((a, b) => a - b);

    placedTimes.forEach((placedMs, index) => {
      const customer = rng.pick(customers);
      const orderId = id('ord');
      const number = formatOrderNumber(index + 1);
      const chosen = rng.sample(sellable, rng.weighted([[1, 45], [2, 30], [3, 15], [4, 10]]));
      const coupon = rng.weighted([[null, 75], ['WELCOME10', 12], ['SHIPFREE', 8], ['BIGBASKET', 5]]);
      const shippingMethod = /** @type {import('@commerce-hub/domain').ShippingMethod} */ (
        rng.weighted([['standard', 75], ['express', 18], ['pickup', 7]])
      );
      const quote = priceLines(
        chosen.map((v, i) => ({ lineId: String(i), variantId: v.id, categoryId: v.categoryId, unitPriceMinor: v.priceMinor, quantity: rng.weighted([[1, 70], [2, 22], [3, 8]]) })),
        { now: new Date(placedMs), promotions, couponCode: coupon, shippingMethod, region: customer.address.region, categoryAncestry: ancestry },
      );

      const ageDays = (nowMs - placedMs) / DAY_MS;
      /** @type {'pending_payment' | 'paid' | 'picking' | 'shipped' | 'delivered' | 'cancelled'} */
      let status;
      if (ageDays > 10) status = rng.weighted([['delivered', 90], ['cancelled', 10]]);
      else if (ageDays > 4) status = rng.weighted([['delivered', 55], ['shipped', 30], ['cancelled', 8], ['picking', 7]]);
      else if (ageDays > 1) status = rng.weighted([['shipped', 35], ['picking', 30], ['paid', 25], ['cancelled', 10]]);
      else status = rng.weighted([['paid', 60], ['picking', 15], ['pending_payment', 15], ['cancelled', 10]]);

      // Lines and (for open orders) reservations. If stock cannot be reserved, the order is treated as already delivered.
      const lineRecords = quote.lines.map((line) => {
        const variant = /** @type {(typeof variants)[number]} */ (chosen[Number(line.lineId)]);
        const stock = /** @type {{ warehouse_id: string } | undefined} */ (stockFor.get(variant.id));
        return { line, variant, warehouseId: stock?.warehouse_id ?? warehouses[0]?.id ?? '' };
      });
      if (status === 'paid' || status === 'picking' || status === 'pending_payment') {
        const ok = lineRecords.every((r) => Number(reserveStock.run(r.line.quantity, r.variant.id, r.warehouseId, r.line.quantity).changes) === 1);
        if (!ok) status = 'delivered';
      }

      const deliveredMs = status === 'delivered' ? Math.min(nowMs - 60_000, placedMs + rng.int(2, 7) * DAY_MS) : null;
      const paymentStatus = {
        pending_payment: 'pending', paid: 'authorized', picking: 'authorized', shipped: 'captured', delivered: 'captured', cancelled: 'voided',
      }[status];
      const appliedCodes = quote.appliedPromotions.map((p) => p.code).filter(Boolean);
      insertOrder.run(
        orderId, number, customer.id, status, paymentStatus,
        quote.subtotalMinor, quote.discountMinor, quote.shippingMinor, quote.taxMinor, quote.totalMinor,
        shippingMethod, JSON.stringify(customer.address), appliedCodes.length ? appliedCodes.join(',') : null,
        iso(placedMs), iso(deliveredMs ?? placedMs), deliveredMs ? iso(deliveredMs) : null,
      );
      for (const code of appliedCodes) bumpPromo.run(code);
      bump('orders');

      const lineIds = lineRecords.map((r) => {
        const lineId = id('oln');
        insertLine.run(lineId, orderId, r.variant.id, r.warehouseId, r.variant.sku, r.variant.productName, r.variant.title, r.variant.finalSale ? 1 : 0, r.line.quantity, r.line.unitPriceMinor, r.line.discountMinor, r.line.totalMinor);
        bump('order_lines');
        return lineId;
      });

      const providerRef = `simpay_seed_${String(index + 1).padStart(6, '0')}`;
      insertPayment.run(id('pay'), orderId, providerRef, 'authorization', status === 'pending_payment' ? 'pending' : 'succeeded', quote.totalMinor, iso(placedMs));
      insertEvent.run(id('oev'), orderId, 'status_changed', null, 'pending_payment', 'Order placed', iso(placedMs));
      const path = {
        pending_payment: [],
        paid: ['paid'],
        picking: ['paid', 'picking'],
        shipped: ['paid', 'picking', 'shipped'],
        delivered: ['paid', 'picking', 'shipped', 'delivered'],
        cancelled: ['cancelled'],
      }[status];
      let previous = 'pending_payment';
      path.forEach((to, step) => {
        const at = deliveredMs && to === 'delivered' ? deliveredMs : placedMs + (step + 1) * rng.int(1, 18) * 60 * 60 * 1000;
        insertEvent.run(id('oev'), orderId, 'status_changed', previous, to, null, iso(Math.min(at, nowMs - 1000)));
        previous = to;
      });
      if (status === 'shipped' || status === 'delivered') {
        insertPayment.run(id('pay'), orderId, providerRef, 'capture', 'succeeded', quote.totalMinor, iso(placedMs + DAY_MS));
      }
      if (status === 'cancelled') {
        insertPayment.run(id('pay'), orderId, providerRef, 'void', 'succeeded', quote.totalMinor, iso(placedMs + 2 * 60 * 60 * 1000));
      }
      if (deliveredMs) {
        delivered.push({
          orderId,
          userId: customer.id,
          deliveredMs,
          lineIds,
          order: {
            status: 'delivered',
            deliveredAt: iso(deliveredMs),
            subtotalMinor: quote.subtotalMinor,
            discountMinor: quote.discountMinor,
            shippingMinor: quote.shippingMinor,
            taxMinor: quote.taxMinor,
            lines: lineRecords.map((r, i) => ({
              orderLineId: /** @type {string} */ (lineIds[i]),
              quantity: r.line.quantity,
              lineTotalMinor: r.line.totalMinor,
              isFinalSale: r.variant.finalSale,
              alreadyReturned: 0,
            })),
          },
        });
      }
    });
    setSequence.run(orderCount);

    // --- Returns ---------------------------------------------------------------
    const insertReturn = db.prepare(`INSERT INTO returns
      (id, number, order_id, user_id, status, reason, customer_note, decision_note, refund_minor, decided_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`);
    const insertReturnLine = db.prepare('INSERT INTO return_lines (id, return_id, order_line_id, quantity, restock) VALUES (?, ?, ?, ?, ?)');
    const markRefunded = db.prepare(`UPDATE orders SET refunded_minor = refunded_minor + ?,
      payment_status = CASE WHEN refunded_minor + ? >= total_minor THEN 'refunded' ELSE 'partially_refunded' END WHERE id = ?`);
    let returnSeq = 0;
    for (const d of delivered) {
      if (!rng.chance(0.07)) continue;
      const eligible = d.order.lines.filter((l) => !l.isFinalSale);
      if (eligible.length === 0) continue;
      const line = rng.pick(eligible);
      const requested = [{ orderLineId: line.orderLineId, quantity: rng.int(1, line.quantity) }];
      const reason = rng.pick(RETURN_REASONS);
      const withinWindow = nowMs - d.deliveredMs < 30 * DAY_MS;
      const status = withinWindow
        ? rng.weighted([['requested', 40], ['approved', 25], ['received', 5], ['refunded', 20], ['rejected', 10]])
        : rng.weighted([['refunded', 80], ['rejected', 15], ['cancelled', 5]]);
      const refund = computeRefund(d.order, requested, reason);
      returnSeq += 1;
      const returnId = id('ret');
      const createdMs = Math.min(nowMs - 1000, d.deliveredMs + rng.int(1, 20) * DAY_MS);
      insertReturn.run(
        returnId, formatReturnNumber(returnSeq), d.orderId, d.userId, status, reason,
        rng.chance(0.5) ? 'Item did not work out for us.' : null,
        status === 'rejected' ? 'Item shows signs of heavy use.' : null,
        status === 'refunded' ? refund.totalMinor : 0,
        iso(createdMs), iso(createdMs),
      );
      insertReturnLine.run(id('rln'), returnId, line.orderLineId, /** @type {{quantity:number}} */ (requested[0]).quantity, reason === 'damaged' ? 0 : 1);
      if (status === 'refunded') {
        markRefunded.run(refund.totalMinor, refund.totalMinor, d.orderId);
        insertPayment.run(id('pay'), d.orderId, `simpay_seed_refund_${returnSeq}`, 'refund', 'succeeded', refund.totalMinor, iso(createdMs));
      }
      bump('returns');
    }
    db.prepare('UPDATE return_sequence SET value = ? WHERE id = 1').run(returnSeq);

    // --- Notifications for the demo shopper --------------------------------------
    const shopper = customers[0];
    if (shopper) {
      db.prepare(`INSERT INTO notifications (id, user_id, audience, channel, template, subject, body, status, created_at, sent_at)
        VALUES (?, ?, 'user', 'in_app', 'welcome', ?, ?, 'sent', ?, ?)`).run(
        id('ntf'), shopper.id, 'Welcome to CommerceHub, Demo', 'Hi Demo, your account is ready. Happy shopping!', iso(nowMs - 400 * DAY_MS), iso(nowMs - 400 * DAY_MS),
      );
      bump('notifications');
    }
  });

  return {
    counts,
    demoAccounts: DEMO_ACCOUNTS.map(({ email, role }) => ({ email, role })),
    demoPassword,
  };
}
