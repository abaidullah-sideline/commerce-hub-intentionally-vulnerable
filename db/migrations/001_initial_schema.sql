-- CommerceHub initial schema. All money columns hold integer minor units (cents).
-- Timestamps are ISO-8601 UTC strings.

CREATE TABLE users (
  id                  TEXT PRIMARY KEY,
  email               TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash       TEXT,
  full_name           TEXT NOT NULL,
  role                TEXT NOT NULL CHECK (role IN ('customer', 'support', 'merchandiser', 'ops_admin')),
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  failed_login_count  INTEGER NOT NULL DEFAULT 0,
  locked_until        TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
) STRICT;

CREATE TABLE sessions (
  id_hash       TEXT PRIMARY KEY,
  user_id       TEXT REFERENCES users (id) ON DELETE CASCADE,
  csrf_token    TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  user_agent    TEXT
) STRICT;
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE addresses (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  label           TEXT NOT NULL,
  recipient_name  TEXT NOT NULL,
  line1           TEXT NOT NULL,
  line2           TEXT,
  city            TEXT NOT NULL,
  region          TEXT NOT NULL,
  postal_code     TEXT NOT NULL,
  country         TEXT NOT NULL,
  is_default      INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at      TEXT NOT NULL
) STRICT;
CREATE INDEX addresses_user_idx ON addresses (user_id);

CREATE TABLE categories (
  id           TEXT PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  parent_id    TEXT REFERENCES categories (id),
  sort_order   INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE products (
  id             TEXT PRIMARY KEY,
  slug           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  category_id    TEXT NOT NULL REFERENCES categories (id),
  brand          TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('draft', 'active', 'archived')),
  is_final_sale  INTEGER NOT NULL DEFAULT 0 CHECK (is_final_sale IN (0, 1)),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
) STRICT;
CREATE INDEX products_category_idx ON products (category_id, status);

CREATE TABLE variants (
  id                TEXT PRIMARY KEY,
  product_id        TEXT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  sku               TEXT NOT NULL UNIQUE,
  title             TEXT NOT NULL,
  options_json      TEXT NOT NULL DEFAULT '{}',
  price_minor       INTEGER NOT NULL CHECK (price_minor >= 0),
  compare_at_minor  INTEGER CHECK (compare_at_minor IS NULL OR compare_at_minor > price_minor),
  weight_grams      INTEGER NOT NULL DEFAULT 0 CHECK (weight_grams >= 0),
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive'))
) STRICT;
CREATE INDEX variants_product_idx ON variants (product_id);

CREATE TABLE warehouses (
  id        TEXT PRIMARY KEY,
  code      TEXT NOT NULL UNIQUE,
  name      TEXT NOT NULL,
  region    TEXT NOT NULL,
  priority  INTEGER NOT NULL DEFAULT 100
) STRICT;

CREATE TABLE stock_levels (
  variant_id     TEXT NOT NULL REFERENCES variants (id) ON DELETE CASCADE,
  warehouse_id   TEXT NOT NULL REFERENCES warehouses (id),
  on_hand        INTEGER NOT NULL CHECK (on_hand >= 0),
  reserved       INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  reorder_point  INTEGER NOT NULL DEFAULT 5 CHECK (reorder_point >= 0),
  PRIMARY KEY (variant_id, warehouse_id),
  CHECK (reserved <= on_hand)
) STRICT;

CREATE TABLE inventory_adjustments (
  id              TEXT PRIMARY KEY,
  variant_id      TEXT NOT NULL REFERENCES variants (id),
  warehouse_id    TEXT NOT NULL REFERENCES warehouses (id),
  delta           INTEGER NOT NULL,
  reason          TEXT NOT NULL,
  note            TEXT,
  actor_user_id   TEXT REFERENCES users (id),
  reference_type  TEXT,
  reference_id    TEXT,
  created_at      TEXT NOT NULL
) STRICT;
CREATE INDEX inventory_adjustments_variant_idx ON inventory_adjustments (variant_id, created_at);

CREATE TABLE promotions (
  id                 TEXT PRIMARY KEY,
  code               TEXT UNIQUE COLLATE NOCASE,
  name               TEXT NOT NULL,
  kind               TEXT NOT NULL CHECK (kind IN ('percent_off', 'amount_off', 'free_shipping')),
  value              INTEGER NOT NULL DEFAULT 0,
  min_subtotal_minor INTEGER NOT NULL DEFAULT 0,
  category_ids_json  TEXT,
  stackable          INTEGER NOT NULL DEFAULT 1 CHECK (stackable IN (0, 1)),
  starts_at          TEXT NOT NULL,
  ends_at            TEXT,
  usage_limit        INTEGER,
  usage_count        INTEGER NOT NULL DEFAULT 0,
  active             INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at         TEXT NOT NULL
) STRICT;

CREATE TABLE carts (
  id            TEXT PRIMARY KEY,
  user_id       TEXT UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  session_key   TEXT UNIQUE,
  coupon_code   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  CHECK (user_id IS NOT NULL OR session_key IS NOT NULL)
) STRICT;

CREATE TABLE cart_lines (
  id          TEXT PRIMARY KEY,
  cart_id     TEXT NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
  variant_id  TEXT NOT NULL REFERENCES variants (id),
  quantity    INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  added_at    TEXT NOT NULL,
  UNIQUE (cart_id, variant_id)
) STRICT;

CREATE TABLE order_sequence (
  id     INTEGER PRIMARY KEY CHECK (id = 1),
  value  INTEGER NOT NULL
) STRICT;
INSERT INTO order_sequence (id, value) VALUES (1, 0);

CREATE TABLE orders (
  id                TEXT PRIMARY KEY,
  number            TEXT NOT NULL UNIQUE,
  user_id           TEXT NOT NULL REFERENCES users (id),
  status            TEXT NOT NULL CHECK (status IN ('pending_payment', 'paid', 'picking', 'shipped', 'delivered', 'cancelled')),
  payment_status    TEXT NOT NULL CHECK (payment_status IN ('pending', 'authorized', 'captured', 'partially_refunded', 'refunded', 'voided', 'failed')),
  currency          TEXT NOT NULL DEFAULT 'USD',
  subtotal_minor    INTEGER NOT NULL,
  discount_minor    INTEGER NOT NULL,
  shipping_minor    INTEGER NOT NULL,
  tax_minor         INTEGER NOT NULL,
  total_minor       INTEGER NOT NULL,
  refunded_minor    INTEGER NOT NULL DEFAULT 0,
  shipping_method   TEXT NOT NULL,
  ship_to_json      TEXT NOT NULL,
  promotion_codes   TEXT,
  placed_at         TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  delivered_at      TEXT
) STRICT;
CREATE INDEX orders_user_idx ON orders (user_id, placed_at);
CREATE INDEX orders_status_idx ON orders (status, placed_at);

CREATE TABLE order_lines (
  id                TEXT PRIMARY KEY,
  order_id          TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  variant_id        TEXT NOT NULL REFERENCES variants (id),
  warehouse_id      TEXT NOT NULL REFERENCES warehouses (id),
  sku               TEXT NOT NULL,
  product_name      TEXT NOT NULL,
  variant_title     TEXT NOT NULL,
  is_final_sale     INTEGER NOT NULL DEFAULT 0,
  quantity          INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_minor  INTEGER NOT NULL,
  discount_minor    INTEGER NOT NULL DEFAULT 0,
  line_total_minor  INTEGER NOT NULL
) STRICT;
CREATE INDEX order_lines_order_idx ON order_lines (order_id);
CREATE INDEX order_lines_variant_idx ON order_lines (variant_id);

CREATE TABLE order_events (
  id             TEXT PRIMARY KEY,
  order_id       TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  type           TEXT NOT NULL,
  from_status    TEXT,
  to_status      TEXT,
  note           TEXT,
  actor_user_id  TEXT REFERENCES users (id),
  created_at     TEXT NOT NULL
) STRICT;
CREATE INDEX order_events_order_idx ON order_events (order_id, created_at);

CREATE TABLE payments (
  id            TEXT PRIMARY KEY,
  order_id      TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  provider_ref  TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('authorization', 'capture', 'void', 'refund')),
  status        TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
  amount_minor  INTEGER NOT NULL,
  created_at    TEXT NOT NULL
) STRICT;
CREATE INDEX payments_order_idx ON payments (order_id);

CREATE TABLE idempotency_keys (
  user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key           TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  order_id      TEXT REFERENCES orders (id),
  created_at    TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
) STRICT;

CREATE TABLE return_sequence (
  id     INTEGER PRIMARY KEY CHECK (id = 1),
  value  INTEGER NOT NULL
) STRICT;
INSERT INTO return_sequence (id, value) VALUES (1, 0);

CREATE TABLE returns (
  id             TEXT PRIMARY KEY,
  number         TEXT NOT NULL UNIQUE,
  order_id       TEXT NOT NULL REFERENCES orders (id),
  user_id        TEXT NOT NULL REFERENCES users (id),
  status         TEXT NOT NULL CHECK (status IN ('requested', 'approved', 'rejected', 'received', 'refunded', 'cancelled')),
  reason         TEXT NOT NULL,
  customer_note  TEXT,
  decision_note  TEXT,
  refund_minor   INTEGER NOT NULL DEFAULT 0,
  decided_by     TEXT REFERENCES users (id),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
) STRICT;
CREATE INDEX returns_user_idx ON returns (user_id, created_at);
CREATE INDEX returns_status_idx ON returns (status, created_at);

CREATE TABLE return_lines (
  id             TEXT PRIMARY KEY,
  return_id      TEXT NOT NULL REFERENCES returns (id) ON DELETE CASCADE,
  order_line_id  TEXT NOT NULL REFERENCES order_lines (id),
  quantity       INTEGER NOT NULL CHECK (quantity > 0),
  restock        INTEGER NOT NULL DEFAULT 1 CHECK (restock IN (0, 1))
) STRICT;

CREATE TABLE notifications (
  id            TEXT PRIMARY KEY,
  user_id       TEXT REFERENCES users (id) ON DELETE CASCADE,
  audience      TEXT NOT NULL DEFAULT 'user' CHECK (audience IN ('user', 'staff')),
  channel       TEXT NOT NULL CHECK (channel IN ('in_app', 'email')),
  template      TEXT NOT NULL,
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed', 'read')),
  attempts      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  sent_at       TEXT,
  read_at       TEXT
) STRICT;
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at);
CREATE INDEX notifications_status_idx ON notifications (channel, status);

CREATE TABLE email_log (
  id               TEXT PRIMARY KEY,
  notification_id  TEXT NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  to_address       TEXT NOT NULL,
  subject          TEXT NOT NULL,
  body             TEXT NOT NULL,
  delivered_at     TEXT NOT NULL
) STRICT;

CREATE TABLE jobs (
  id            TEXT PRIMARY KEY,
  type          TEXT NOT NULL,
  payload_json  TEXT NOT NULL DEFAULT '{}',
  status        TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  attempts      INTEGER NOT NULL DEFAULT 0,
  max_attempts  INTEGER NOT NULL DEFAULT 5,
  run_at        TEXT NOT NULL,
  locked_at     TEXT,
  last_error    TEXT,
  dedupe_key    TEXT UNIQUE,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
) STRICT;
CREATE INDEX jobs_ready_idx ON jobs (status, run_at);

CREATE TABLE report_snapshots (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL,
  period_start  TEXT NOT NULL,
  period_end    TEXT NOT NULL,
  data_json     TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  UNIQUE (kind, period_start, period_end)
) STRICT;

CREATE TABLE audit_log (
  id             TEXT PRIMARY KEY,
  actor_user_id  TEXT REFERENCES users (id),
  action         TEXT NOT NULL,
  entity_type    TEXT NOT NULL,
  entity_id      TEXT NOT NULL,
  details_json   TEXT NOT NULL DEFAULT '{}',
  created_at     TEXT NOT NULL
) STRICT;
CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id);
