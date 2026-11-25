# BYN Stock API — Contract v1 (DRAFT, awaiting approval)

Status: **draft**. Nothing here is implemented yet. Once approved, the backend (Next.js Route Handlers + Drizzle + Supabase Postgres) is built to this contract and `lib/store.tsx` swaps localStorage for these calls.

Every endpoint maps 1:1 to an existing function in `lib/store.tsx` / `lib/domain.ts`, so validation rules and error messages stay the same as today.

---

## 1. Conventions

| Item | Rule |
|---|---|
| Base URL | `/api/v1` (same origin as the Next.js app) |
| Format | JSON in, JSON out. `Content-Type: application/json` |
| Auth | Supabase Auth session cookie (set by `@supabase/ssr`). Every endpoint requires a signed-in user unless marked **public**. No session → `401` |
| IDs | UUID v4 strings |
| Money | Integer **rupiah** (`21000`, never `21000.00` or strings) |
| Quantities | Integer **dus** (cartons). Signed only on stock movements |
| Datetimes | ISO 8601 UTC, e.g. `2026-11-25T03:00:00.000Z` |
| Dates (no time) | `YYYY-MM-DD`, e.g. `deliveryDate` |
| Field names | camelCase (same as `lib/types.ts`) |
| Optional fields | Returned as `null` when empty (today's types use `undefined`; FE should treat both the same) |

### Success envelope

```json
{ "data": <object | array> }
```

Lists that paginate also return `meta`:

```json
{ "data": [...], "meta": { "page": 1, "pageSize": 50, "total": 132 } }
```

Query params for paginated lists: `page` (default 1), `pageSize` (default 50, max 200).

### Error envelope

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Stok tidak cukup: Kopi Susu Gelas (kurang 3 dus).",
    "details": { }
  }
}
```

`message` is the same Indonesian text `lib/domain.ts` returns today, safe to show in a toast as-is. Branch on `code`, not on `message`.

| HTTP | `code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Bad body/query (missing field, non-integer qty, bad date). `details.fields` = `{ field: message }` |
| 401 | `UNAUTHENTICATED` | No/expired session |
| 403 | `FORBIDDEN` | Signed in but not allowed (see §9 roles) |
| 404 | `NOT_FOUND` | Resource id doesn't exist |
| 409 | `CONFLICT` | Duplicate (e.g. store name taken) |
| 409 | `INVALID_STATE` | Action not allowed in current state (cancel a delivered order, pay a lunas bon) |
| 409 | `INSUFFICIENT_STOCK` | Deliver with not enough stock. `details.shortages` = `Shortage[]` |
| 422 | `NO_CHANGE` | Stock recount equals recorded stock |
| 500 | `INTERNAL` | Anything else |

---

## 2. Auth

Login/logout go **straight through the Supabase JS client** — no custom endpoint.

```ts
await supabase.auth.signInWithPassword({ email, password }); // login-screen.tsx
await supabase.auth.signOut();
```

Next.js middleware refreshes the session cookie and redirects unauthenticated users from `/(app)/*` to `/login`.

### `GET /me`

```json
{ "data": { "id": "uuid", "email": "owner@byn.id", "name": "Owner", "role": "owner" } }
```

---

## 3. Shared response shapes

```ts
type ID = string;

interface Category {
  id: ID;
  name: string;            // "Teh", "Jus", ...
  productCount: number;    // computed
  createdAt: string;
  updatedAt: string;
}

interface Product {
  id: ID;
  name: string;
  size: string;            // "180 ml"
  category: { id: ID; name: string };
  unitsPerDus: number;
  pricePerDus: number;     // rupiah
  minStockDus: number;
  // computed by the server:
  stockDus: number;        // sum of movements
  reservedDus: number;     // in confirmed (not yet delivered) orders
  availableDus: number;    // stockDus - reservedDus (can be negative)
  isLowStock: boolean;     // stockDus < minStockDus
  createdAt: string;
  updatedAt: string;
}

type MovementType = "initial" | "in" | "delivery" | "adjust";

interface StockMovement {
  id: ID;
  productId: ID;
  type: MovementType;
  qtyDus: number;          // signed: + in, - out
  orderId: ID | null;
  storeName: string | null; // filled for type "delivery" (saves a lookup in product-screen)
  note: string | null;
  createdBy: ID | null;
  createdAt: string;
}

interface Store {
  id: ID;
  name: string;
  area: string;
  phone: string | null;    // digits only, e.g. "081200001101"
  notes: string | null;
  // computed:
  outstanding: number;     // unpaid bon total, rupiah
  openBons: number;        // count of unpaid bons
  createdAt: string;
}

type OrderStatus = "confirmed" | "delivered" | "cancelled";

interface OrderItem {
  productId: ID;
  productName: string;     // current product name (only the price is frozen)
  productSize: string;
  qtyDus: number;
  pricePerDus: number;     // price frozen at order time
  subtotal: number;        // qtyDus * pricePerDus
}

interface Order {
  id: ID;
  storeId: ID;
  storeName: string;
  deliveryDate: string;    // YYYY-MM-DD
  status: OrderStatus;
  items: OrderItem[];
  totalDus: number;
  total: number;           // rupiah
  payment: Payment | null; // null until delivered
  createdAt: string;
  deliveredAt: string | null;
  cancelledAt: string | null;
}

type PaymentMethod = "cash" | "bon";

interface PaymentEntry {
  id: ID;
  amount: number;
  paidAt: string;
  createdBy: ID | null;
}

interface Payment {
  id: ID;
  orderId: ID;
  storeId: ID;
  method: PaymentMethod;
  amount: number;          // = order total
  paid: number;            // sum of entries
  remaining: number;       // amount - paid
  isLunas: boolean;        // remaining === 0
  entries: PaymentEntry[];
  createdAt: string;
}

interface Shortage { productId: ID; productName: string; need: number; have: number; }
```

---

## 4. Categories, products & stock

### `GET /categories`
For the product form dropdown and the stock-screen filter. Sorted by `name`.
→ `{ data: Category[] }`

### `POST /categories`
```json
{ "name": "Teh" }
```
`name` required, unique case-insensitively → else `409 CONFLICT` "Kategori dengan nama ini sudah ada."
→ `201` `{ data: Category }`

### `PATCH /categories/:id`
Rename. Same rules as create. → `200` `{ data: Category }`

### `GET /products`
Query: `q` (search name/size/category name), `categoryId`, `lowStock=true`.
Returns `Product[]` (not paginated; catalog is small). Sorted by `name`.

### `GET /products/:id`
Returns `Product`. Movement history is a separate call (below).

### `POST /products`
Replaces `addProduct`.
```json
{
  "name": "Teh Gelas Melati",
  "size": "180 ml",
  "categoryId": "uuid",
  "unitsPerDus": 24,
  "pricePerDus": 21000,
  "minStockDus": 20,
  "initialStockDus": 60
}
```
Rules: `name` non-empty (trimmed); `categoryId` must exist; `unitsPerDus`, `pricePerDus` integers > 0; `minStockDus`, `initialStockDus` integers ≥ 0. Same `name` + `size` as an existing product (case-insensitive) → `409 CONFLICT` "Produk dengan nama dan ukuran ini sudah ada." If `initialStockDus > 0` an `initial` movement is written in the same transaction.
→ `201` `{ data: Product }`

### `PATCH /products/:id`
Replaces `updateProduct`. Body = any subset of the product fields above (not `initialStockDus`). Changing `pricePerDus` does **not** change existing orders.
→ `200` `{ data: Product }`

### `POST /products/:id/stock-in`
Replaces `addStockIn` (barang masuk).
```json
{ "qtyDus": 40, "note": "Kiriman supplier" }
```
`qtyDus` integer > 0. `note` optional.
→ `201` `{ data: { movement: StockMovement, product: Product } }`

### `POST /products/:id/adjustments`
Replaces `adjustStock` (Friday recount). Send the **physically counted** total; server writes the difference.
```json
{ "countedDus": 27, "note": "Hitung ulang Jumat" }
```
`countedDus` integer ≥ 0. Equal to current stock → `422 NO_CHANGE`. Default note: `"Hitung ulang stok"`.
→ `201` `{ data: { movement: StockMovement, product: Product } }`

### `GET /stock-movements`
Query: `productId`, `type` (comma list), `from`, `to` (ISO datetimes), pagination. Newest first.
→ `{ data: StockMovement[], meta }`

---

## 5. Stores (toko)

### `GET /stores`
Query: `q` (name/area search), `hasBon=true`. Sorted by `name`.
→ `{ data: Store[] }`

### `GET /stores/:id`
→ `{ data: Store }`. Orders for the store: `GET /orders?storeId=:id`.

### `POST /stores`
Replaces `addStore` (also used inline from the new-order drawer).
```json
{ "name": "Warung Barokah", "area": "Gang Melati", "phone": null, "notes": null }
```
`name` required, unique case-insensitively → else `409 CONFLICT` "Toko dengan nama ini sudah ada."
`phone` optional. The server strips spaces, dashes and `+` and converts a leading `62` to `0`, then stores digits only (8–15 digits, e.g. `0812-0000-1101` → `081200001101`). Anything else → `400 VALIDATION_ERROR` "Nomor telepon tidak valid." FE formats it for display.
→ `201` `{ data: Store }`

---

## 5b. Audit log

Every create/update of a category, product or store is recorded with who changed it and the before/after values.

### `GET /audit-log`
Query: `entity` (`category` | `product` | `store`), `entityId`, `from`, `to`, pagination. Newest first.
```json
{
  "data": [
    {
      "id": "uuid",
      "entity": "product",
      "entityId": "uuid",
      "action": "update",
      "changes": { "pricePerDus": { "from": 21000, "to": 22000 } },
      "changedBy": { "id": "uuid", "name": "Owner" },
      "changedAt": "2026-11-25T03:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "pageSize": 50, "total": 3 }
}
```
`action` is `create` or `update`. For `create`, every field is listed with `from: null`.

Products, stores and categories also carry `createdBy` / `updatedBy` (`{ id, name } | null`) in their responses.

---

## 6. Orders (pesanan) & delivery (pengiriman)

### `GET /orders`
Query: `status` (comma list, e.g. `confirmed`), `storeId`, `deliveryDate` (exact), `from` / `to` (on `deliveryDate`), `q` (store name), pagination. Default sort `deliveryDate asc, createdAt asc`.
→ `{ data: Order[], meta }`

Delivery screen = `GET /orders?status=confirmed`.

### `GET /orders/:id`
→ `{ data: Order }` (items + payment with entries).

### `POST /orders`
Replaces `createOrder`.
```json
{
  "storeId": "uuid",
  "deliveryDate": "2026-11-27",
  "items": [
    { "productId": "uuid", "qtyDus": 5 },
    { "productId": "uuid", "qtyDus": 3 }
  ]
}
```
Rules: store exists; valid date; ≥ 1 item; no duplicate `productId`; each `qtyDus` integer > 0. `pricePerDus` is copied from the product server-side (client never sends price). Stock is **not** checked here (it reserves; checked on deliver). New order status = `confirmed`.
→ `201` `{ data: Order }`

### `POST /orders/:id/cancel`
Replaces `cancelOrder`. Only `confirmed` → else `409 INVALID_STATE`.
→ `200` `{ data: Order }`

### `POST /orders/:id/deliver`
Replaces `deliverOrder`. **One DB transaction**: lock product rows, check stock, write `delivery` movements, set `delivered`, create payment.
```json
{ "method": "cash" }   // or "bon"
```
- `cash` → payment with one entry for the full amount (lunas).
- `bon` → payment with no entries.
- Not enough stock → `409 INSUFFICIENT_STOCK`, `details.shortages: Shortage[]`, nothing written.
- Not `confirmed` → `409 INVALID_STATE`.

→ `200` `{ data: Order }` (with `payment`)

### `GET /orders/:id/shortages`
Replaces `shortagesFor` for the pre-check before the deliver dialog.
→ `{ data: Shortage[] }` (empty = OK to deliver)

---

## 7. Bon & payments

### `GET /bons`
Bon screen: one row per store with unpaid bons.
Query: `q` (store name). Sorted by `outstanding desc`.
```json
{
  "data": [
    { "store": { "id": "uuid", "name": "Toko Madura Bu Siti", "area": "Pasar Baru" },
      "outstanding": 145000, "openBons": 3, "oldestDays": 12 }
  ]
}
```

### `GET /payments`
Query: `storeId`, `method`, `open=true` (remaining > 0), pagination. Oldest first.
→ `{ data: Payment[], meta }`

### `POST /payments/:id/entries`
Replaces `recordPayment` (pay one bon, from the order screen).
```json
{ "amount": 50000 }
```
Integer > 0, ≤ remaining. Already lunas → `409 INVALID_STATE`. Over remaining → `400 VALIDATION_ERROR` "Jumlah bayar melebihi sisa bon."
→ `201` `{ data: Payment }`

### `POST /stores/:id/payments`
Replaces `recordStorePayment` (pay a store's bons, **oldest first**, split across them). One transaction.
```json
{ "amount": 100000 }
```
Store has no bon → `409 INVALID_STATE`. Over store total → `400`.
→ `201` `{ data: { store: Store, payments: Payment[] } }` (only the payments touched)

---

## 8. Dashboard

### `GET /dashboard`
All home-screen numbers in one call (replaces the `useMemo` in `home-screen.tsx` and the badge counts in `app-shell.tsx`). Week = Monday-start, timezone **Asia/Jakarta**.
```json
{
  "data": {
    "totalStockDus": 412,
    "productCount": 8,
    "salesLast7Days": 1850000,
    "salesPrev7Days": 1620000,
    "weeklySales": [
      { "weekStart": "2026-10-19", "total": 1400000, "current": false },
      { "weekStart": "2026-11-23", "total": 520000,  "current": true }
    ],
    "nextDelivery": { "date": "2026-11-27", "orders": [ /* Order[] */ ] },
    "overdueDeliveries": 1,
    "pendingDeliveries": 7,
    "lowStock": [ /* Product[] */ ],
    "outstanding": 845000,
    "bonStores": 4,
    "forecast": [
      { "product": { /* Product */ }, "perDelivery": 12, "stockDus": 18 }
    ]
  }
}
```
`weeklySales` = last 6 weeks, oldest first. `forecast` = same placeholder rule as today (4-week sold dus ÷ 8 delivery days, top 4) until the ML service is wired.

---

## 9. Out of scope for v1 / open questions

1. **Roles** — v1 assumes every signed-in user is the owner with full access. Need staff with fewer permissions (e.g. no price edits)? Then `403` rules get added per endpoint.
2. **Multi-business** — assumes one business (BYN). If several, every table gets a `business_id` scoped by Supabase RLS.
3. **Edit/delete** — no delete for products, stores, orders, or payment entries (matches today's UI). Mistakes are fixed with stock adjustments / cancel. Want `PATCH /stores/:id` or reversing a payment entry?
4. **Assistant** — `/api/chat` (FastAPI chatbot proxy) is separate, not in this contract.
5. **Demo reset** — `lib/seed.ts` is ported to `npm run db:seed` (dev/staging). `resetDemo` becomes a dev-only `POST /dev/seed` that runs the same script; returns `404` in production.
6. **Realtime** — not in v1. FE refetches after each mutation (or uses Supabase Realtime later).

---

## 10. Data model

See [`DB_SCHEMA.md`](./DB_SCHEMA.md) for the full table design (draft).
