# BYN Stock — Database Table Design (DRAFT v3)

Status: **draft v3.4 (2026-12-17: own auth, payment reversal, imports), synced with** [`API_CONTRACT.md`](./API_CONTRACT.md) v1.6 (team contract v1.2 + Full-Stack additions).
Postgres on Supabase, defined in Drizzle (`lib/db/schema.ts`), migrations by `drizzle-kit` in `drizzle/`.

---

## 1. Principles

1. **Stock is a ledger.** No stock column. Stock = `SUM(stock_movements.qty_dus)`, rows append-only.
2. **Owed money is computed.** `remaining = payments.amount_rp − SUM(payment_entries.amount_rp)`; nothing stores "lunas".
3. **Prices are frozen** in `order_items.price_per_dus_rp` at order time.
4. **Integers only** for rupiah and dus.
5. **The DB guards invariants** with `CHECK`, `UNIQUE`, FKs, backing up API validation.
6. **No hard deletes** (v1). Orders are cancelled, not deleted.
7. **Every change is attributed** (`created_by` etc.) and master data keeps a before/after history in `audit_log`.

---

## 2. ERD

```mermaid
erDiagram
  profiles      ||--o{ audit_log : "changed_by"
  profiles      ||--o{ chat_sessions : owns
  chat_sessions ||--o{ chat_messages : contains
  categories    ||--o{ products : groups
  products      ||--o{ stock_movements : has
  products      ||--o{ order_items : "ordered in"
  stores        ||--o{ orders : places
  orders        ||--|{ order_items : contains
  orders        ||--|| payments : "billed by (at order)"
  orders        ||--o{ stock_movements : "delivery rows"
  payments      ||--o{ payment_entries : "paid by"
```

`created_by` / `updated_by` / `delivered_by` / `cancelled_by` → `profiles` are left out of the diagram.

---

## 3. Enums

| Enum | Values | API mapping |
|---|---|---|
| `user_role` | `owner`, `staff` | `role`; imports and payment reversal are owner only |
| `movement_type` | `initial`, `in`, `out`, `delivery`, `adjust` | `source`; `type` = `in` if qty > 0 else `out` |
| `order_status` | `dipesan`, `dikirim`, `dibatalkan` | `status` |
| `payment_method` | `cash`, `bon` | `paymentMethod` |
| `store_type` | `toko`, `agen` | store `type` [v1.5] |
| `import_entity` | `products`, `stores`, `orders` | `{entity}` in `/import/{entity}` |
| `import_status` | `uploaded`, `previewed`, `committed` | |
| `audit_entity` | `category`, `product`, `store` | |
| `audit_action` | `create`, `update` | |
| `chat_intent` | `stok`, `penjualan`, `pembayaran`, `lainnya` | `intent` |
| `chat_answer_type` | `data`, `no_data`, `out_of_scope` | `answerType` |

`paymentStatus` is **not** stored: `lunas` when remaining = 0, else `bon`.

---

## 4. Tables

Common: `id uuid PK DEFAULT gen_random_uuid()`, timestamps `timestamptz DEFAULT now()`.
**+ attribution** = `created_by uuid NULL`, `updated_by uuid NULL`, FK → `profiles` `ON DELETE SET NULL`.

### 4.1 `profiles`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` | PK |
| `username` | text | no | | `UNIQUE (lower(username))`, `CHECK (username ~ '^[a-z0-9._]{3,50}$')` |
| `name` | text | no | `''` | |
| `role` | `user_role` | no | `'owner'` | |
| `password_hash` | text | yes | | `scrypt$<salt>$<hash>`; without one the user cannot log in |
| `created_at` / `updated_at` | timestamptz | no | `now()` | |

Login (3.1): look up `username`, compare the password with `password_hash`, then sign our own tokens.

### 4.2 `categories`

| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| `id` | uuid | no | random | PK |
| `name` | text | no | | `CHECK (btrim(name) <> '')`, `UNIQUE (lower(btrim(name)))` |
| `created_at` / `updated_at` | timestamptz | no | `now()` | |
| + attribution | | | | |

`POST /products` with an unknown category name inserts here in the same transaction.

### 4.3 `products`

| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| `id` | uuid | no | random | PK |
| `name` | text | no | | `CHECK (btrim(name) <> '')` |
| `category_id` | uuid | no | | FK → `categories` RESTRICT |
| `price_per_dus_rp` | integer | no | | `CHECK (> 0)` |
| `min_stock_dus` | integer | no | `0` | `CHECK (>= 0)` |
| `archived` | boolean | no | `false` | [v1.4] hidden from active lists and order pickers |
| `created_at` / `updated_at` | timestamptz | no | `now()` | |
| + attribution | | | | |

Indexes: `UNIQUE (lower(btrim(name)))` → code 21; `(category_id)`. The size is written in the name ("Teh Gelas Melati 180 ml"), as in team contract v1.2.

[v1.4] A product can be deleted only if no `order_items` row references it; its movements are deleted with it (the one exception to the append-only ledger, allowed because nothing else depends on them). Otherwise it is archived.

### 4.4 `stock_movements` (append-only ledger)

| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| `id` | uuid | no | random | PK |
| `product_id` | uuid | no | | FK → `products` RESTRICT |
| `type` | `movement_type` | no | | |
| `qty_dus` | integer | no | | signed |
| `order_id` | uuid | yes | | FK → `orders` RESTRICT |
| `note` | text | yes | | `CHECK (length(note) <= 200)` |
| `created_by` | uuid | yes | | FK → `profiles` SET NULL |
| `created_at` | timestamptz | no | `now()` | |

Checks:
- `initial`, `in` → `qty_dus > 0`; `out` → `qty_dus < 0`; `adjust` → `qty_dus <> 0`
- `delivery` → `qty_dus < 0`, or `qty_dus > 0` with a `note` [v1.4]: the reversal written when a delivery is undone (`Pengiriman dibatalkan`)
- `(type = 'delivery') = (order_id IS NOT NULL)`

Indexes: `(product_id, created_at DESC)`, `(order_id)`, `(type, created_at)`.
Stock never goes below 0: `out` / `delivery` / `adjust` lock the product row (`FOR UPDATE`) and re-check stock in the transaction.

### 4.5 `stores`

| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| `id` | uuid | no | random | PK |
| `code` | text | no | `'TOKO-' \|\| lpad(nextval('store_code_seq')::text, 3, '0')` | `UNIQUE`; the chat `customerRef` |
| `name` | text | no | | `CHECK (btrim(name) <> '')`, `UNIQUE (lower(btrim(name)))` |
| `area` | text | no | `''` | |
| `phone` | text | yes | | `CHECK (phone ~ '^[0-9]{8,15}$')` |
| `notes` | text | yes | | |
| `type` | `store_type` | no | `'toko'` | [v1.5] `toko` pays lunas only; `agen` may also take bon (tempo). Enforced by the API when an order is created |
| `archived` | boolean | no | `false` | [v1.4] hidden from active lists and the order store picker; deletable only with no orders and no payments |
| `created_at` / `updated_at` | timestamptz | no | `now()` | |
| + attribution | | | | |

`POST /orders` with an unknown `customerName` inserts here in the same transaction.

### 4.6 `orders`

| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| `id` | uuid | no | random | PK |
| `store_id` | uuid | no | | FK → `stores` RESTRICT |
| `order_date` | date | no | today (Jakarta) | |
| `scheduled_delivery_date` | date | yes | | `CHECK (>= order_date)` |
| `status` | `order_status` | no | `'dipesan'` | |
| `delivered_date` | date | yes | | actual date from 3.9 |
| `delivered_at` | timestamptz | yes | | |
| `cancelled_at` | timestamptz | yes | | |
| `created_by` / `delivered_by` / `cancelled_by` | uuid | yes | | FK → `profiles` SET NULL |
| `created_at` / `updated_at` | timestamptz | no | `now()` | |

Checks:
- `(status = 'dikirim') = (delivered_at IS NOT NULL AND delivered_date IS NOT NULL)`
- `(status = 'dibatalkan') = (cancelled_at IS NOT NULL)`

Indexes: `(status, scheduled_delivery_date)`, `(store_id, order_date DESC)`, `(order_date)`, `(delivered_date) WHERE status = 'dikirim'`.

### 4.7 `order_items`

| Column | Type | Null | Constraint |
|---|---|---|---|
| `order_id` | uuid | no | FK → `orders` CASCADE |
| `product_id` | uuid | no | FK → `products` RESTRICT |
| `qty_dus` | integer | no | `CHECK (> 0)` |
| `price_per_dus_rp` | integer | no | `CHECK (> 0)`, frozen |

PK `(order_id, product_id)` (no duplicate product per order). Index `(product_id)`.

### 4.8 `payments` (one per order, created **with the order**)

| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| `id` | uuid | no | random | PK |
| `order_id` | uuid | no | | FK → `orders` RESTRICT, `UNIQUE` |
| `store_id` | uuid | no | | FK → `stores` RESTRICT (copy, for fast receivables) |
| `method` | `payment_method` | no | | |
| `amount_rp` | bigint | no | | `CHECK (> 0)`, = order total |
| `voided_at` | timestamptz | yes | | set when the order is cancelled |
| `created_at` | timestamptz | no | `now()` | |

Index `(store_id, created_at) WHERE voided_at IS NULL`.
`cash` → one `payment_entries` row for the full amount is written in the same transaction (lunas immediately, per v1.2).
Cancelling an order sets `voided_at`; voided payments are excluded from receivables, `totalBonRp` and sales. (Refunding cash is outside the app.)

### 4.9 `payment_entries`

| Column | Type | Null | Default | Constraint |
|---|---|---|---|---|
| `id` | uuid | no | random | PK |
| `payment_id` | uuid | no | | FK → `payments` CASCADE |
| `amount_rp` | bigint | no | | `CHECK (> 0)` |
| `paid_date` | date | no | today (Jakarta) | `paidDate` |
| `created_by` | uuid | yes | | FK → `profiles` SET NULL |
| `created_at` | timestamptz | no | `now()` | |
| `reversed_at` | timestamptz | yes | | set when the owner reverses the entry; it then stops counting as paid |
| `reversed_by` | uuid | yes | | FK → `profiles` |
| `reverse_reason` | text | yes | | |

Index `(payment_id)`. Overpayment (code 24) blocked in the API (payment row locked) + `BEFORE INSERT` trigger. Inserts on a voided payment are rejected by the trigger.

### 4.10 `audit_log` (append-only)

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | uuid | no | PK |
| `entity` | `audit_entity` | no | |
| `entity_id` | uuid | no | no FK, history survives |
| `action` | `audit_action` | no | |
| `changes` | jsonb | no | `{ "price_per_dus_rp": { "from": 21000, "to": 22000 } }` |
| `changed_by` | uuid | yes | FK → `profiles` SET NULL |
| `changed_at` | timestamptz | no | `now()` |

Index `(entity, entity_id, changed_at DESC)`.
Written by `AFTER INSERT OR UPDATE` triggers on `categories`, `products`, `stores`. The user comes from `current_setting('app.user_id')`, set by the API with `SET LOCAL` at the start of every write transaction; a `BEFORE` trigger fills `created_by` / `updated_by` from the same setting. No-op updates log nothing.

### 4.11 `chat_sessions`

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | random (the `sessionId`) |
| `user_id` | uuid | no | FK → `profiles` CASCADE |
| `created_at` | timestamptz | no | `now()` |

Index `(user_id, created_at DESC)`.

### 4.12 `chat_messages`

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | uuid | no | PK |
| `session_id` | uuid | no | FK → `chat_sessions` CASCADE |
| `question` | text | no | `CHECK (length(question) BETWEEN 1 AND 500)` |
| `answer` | text | no | already mapped back to store names |
| `intent` | `chat_intent` | no | |
| `answer_type` | `chat_answer_type` | no | |
| `created_at` | timestamptz | no | `now()` |

Index `(session_id, created_at)`. Failed AI calls (code 19) are not stored.

### 4.13 `imports`

One row per uploaded spreadsheet. The file is in R2; this row stays after the file expires.

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` | PK |
| `entity` | `import_entity` | no | | |
| `file_name` | text | no | | 1–255 characters |
| `file_hash` | text | yes | | used to warn about a file that was already imported |
| `status` | `import_status` | no | `'uploaded'` | |
| `result` | jsonb | yes | | inserted / stock added / skipped counts |
| `created_by` | uuid | yes | | FK → `profiles` |
| `created_at` | timestamptz | no | `now()` | |
| `committed_at` | timestamptz | yes | | set only when `status = 'committed'` (`CHECK`) |

---

## 5. Views

| View | Columns | Used by |
|---|---|---|
| `product_stock` | `product_id`, `stock_dus`, `reserved_dus` (items in `dipesan` orders) | 3.2, P1, 3.12, 3.13, chat context |
| `payment_balances` | `payment_id`, `order_id`, `store_id`, `method`, `amount_rp`, `paid_rp`, `remaining_rp` (non-voided only) | 3.8, 3.10, 3.11, B1–B3, 3.12 |
| `daily_sales` | `product_id`, `date` (= `delivered_date`), `sold_dus`, `sales_rp` | 3.12 `salesTrend`, 3.13 `salesHistory`, chat `salesSummary` |

Plain views; data volume is small.

---

## 6. Writes per endpoint (each one transaction, starting with `SET LOCAL app.user_id`)

| Endpoint | Rows |
|---|---|
| 3.3 Tambah produk | `categories` (if new) → `products` → `stock_movements(initial)` if stock > 0; audit rows by trigger |
| P2 Edit produk | `products` update (+ `categories` if new name); audit diff |
| 3.4 Barang masuk | `stock_movements(in, +qty)` |
| 3.5 Barang keluar | lock product → check stock → `stock_movements(out, −qty)` |
| S1 Hitung ulang | lock product → `stock_movements(adjust, counted − current)` |
| C2/C3, T3/T4 | `categories` / `stores` insert/update; audit |
| 3.7 Catat pesanan | `stores` (if new name, as `toko`) → `orders(dipesan)` → `order_items` (price copied) → `payments` → `payment_entries` (full) if cash |
| O2 Batal | `orders` → `dibatalkan`, `cancelled_*`; `payments.voided_at` |
| 3.9 Kirim | lock products `FOR UPDATE` (by id) → check all → `stock_movements(delivery, −qty)` each → `orders` → `dikirim`, `delivered_*` |
| 3.10 Lunasi | lock payment → `payment_entries(remaining)` |
| B1 Bayar sebagian | lock payment → `payment_entries(amount)` |
| B2 Bayar bon toko | lock store's open payments oldest first → one `payment_entries` per bon touched |
| 3.14 Chat | `chat_sessions` (if new) → `chat_messages` (after AI answers) |

---

## 7. Security

- DB is reached **only from the server** (route handlers → Drizzle → Supabase pooler `DATABASE_URL`).
- Route handlers verify `Authorization: Bearer` (our own HS256 JWT) → code 18 on failure.
- **RLS enabled on every table, no policies**: Supabase's auto REST API exposes nothing.
- All env vars are server-only: `AUTH_JWT_SECRET`, `DATABASE_URL`, `AI_SERVICE_URL`, `AI_SERVICE_API_KEY`, `R2_*`. Nothing uses `NEXT_PUBLIC_`.
- Store names never go to the AI service; only `stores.code`.

---

## 8. Seed (dev / staging)

`npm run db:seed` (and `POST /dev/seed`) ports `lib/seed.ts`: owner profile (`username: owner`), 6 categories, 8 products with opening stock, 6 stores (`TOKO-001`…), ~6 weeks of orders (payment method at order time), deliveries, cancellations and bon payments, written through the same service functions as the API. Refuses to run when `NODE_ENV=production`. Six weeks gives ≥ 14 delivery days per active product, enough for 3.13.

---

## 9. Decisions log

| Date | Decision |
|---|---|
| 2026-11-25 | Unique product per name; categories table; phone digits only; audit log; seed script |
| 2026-11-25 | Follow team contract v1.2: payment method at order (D1); keep stores, accept `customerName` (D2); full + partial bon payments (D3); `stock/out` + recount (D4); `order_date` + `scheduled_delivery_date` + `delivered_date` (D5); `dibatalkan` status (D6); no `size` / `units_per_dus` columns, size goes in the name (D7, revised 2026-11-27 to match the simplified FE product form); dashboard returns v1.2 + app fields (D8) |
| 2026-12-04 | [v1.5] `stores.type` (`toko` / `agen`, default `toko`). Bon (tempo) only for agen; checked when an order is created, not by a DB constraint, so bon recorded before a store became toko stays valid and payable. Migration `0003` sets every existing store to `toko` |
