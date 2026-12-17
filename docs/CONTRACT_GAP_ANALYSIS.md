# Gap Analysis — Team Contract v1.2 vs current build

> **Historical.** Compares the team contract with the build before the backend existed. Mentions of Supabase Auth no longer apply; see [`BACKEND.md`](./BACKEND.md).

> **Resolved 2026-11-25:** all recommendations D1–D8 accepted and applied in `API_CONTRACT.md` (v1.3 draft) and `DB_SCHEMA.md` (v3). This file is kept as the record of why.

Compares three things:

- **Team** = `API_Contract_A26-CS018_v1.2.md` (team-wide agreement, still awaiting sign-off)
- **App** = what `stock-fs-app` does today (`lib/domain.ts`, `lib/store.tsx`, screens)
- **Draft** = my `docs/API_CONTRACT.md` + `docs/DB_SCHEMA.md`

Legend: ✅ match · ⚠️ same feature, different shape · ❌ conflicting behaviour · ➕ exists on one side only

---

## 1. Conventions

| Topic | Team v1.2 | Draft | Status |
|---|---|---|---|
| Prefix | `/api/v1/` | `/api/v1` | ✅ |
| Envelope | `{ responseMessage, responseCode, data }`, `data: null` on error | `{ data }` / `{ error: { code, message, details } }` | ⚠️ adopt team |
| Error codes | numeric strings `00`, `11`–`20`, `99` | string codes (`VALIDATION_ERROR`…) | ⚠️ adopt team, see §4 |
| Auth | `POST /auth/login` (username + password) → `Authorization: Bearer {token}` | Supabase cookie session, no login endpoint | ⚠️ adopt team (Supabase still works, see §5) |
| Login field | `username` | App UI asks for **email** | ⚠️ |
| Pagination | `page`, `limit` (20, max 100) → `{ items, page, limit, total }` inside `data` | `page`, `pageSize` (50, max 200) → `meta` | ⚠️ adopt team |
| Create status | `200 OK` | `201 Created` | ⚠️ adopt team |
| Money field names | suffix `Rp` (`pricePerDusRp`, `totalRp`, `amountRp`) | no suffix | ⚠️ adopt team |
| Status values | Indonesian: `dipesan`/`dikirim`, `lunas`/`bon` | English: `confirmed`/`delivered`/`cancelled` | ⚠️ adopt team, but team has **no cancelled** |
| Dates / money / dus | YYYY-MM-DD, ISO 8601, integer rupiah, integer dus | same | ✅ |
| IDs | `string(36)` (samples show `P001`) | UUID | ✅ UUID fits 36 |

---

## 2. Endpoint-by-endpoint

| # | Team endpoint | App today | Draft | Status | Notes |
|---|---|---|---|---|---|
| 1 | `POST /auth/login` | Login screen, UI only (email) | none (Supabase client) | ⚠️ | Wrap Supabase sign-in, return `{ token, expiresIn }` |
| 2 | `GET /products` | stock screen | `GET /products` | ⚠️ | Team has no `size`, `unitsPerDus`, `reservedDus`; size lives inside `name` ("Air Mineral Gelas 240 ml"). `category` is a string |
| 3 | `POST /products` | `addProduct` | `POST /products` | ⚠️ | Team has no `size` / `unitsPerDus`; `category` is a **name**, not `categoryId`; `initialStockDus` required |
| 4 | `POST /stock/in` | `addStockIn` | `POST /products/:id/stock-in` | ⚠️ | Only the URL differs (`productId` in body) |
| 5 | `POST /stock/out` | ❌ none | none | ❌ | Team: subtract X dus (damaged/lost). App: **recount** sets stock to the counted total (`adjustStock`). Different semantics |
| 6 | `GET /stock/movements` | product history | `GET /stock-movements` | ⚠️ | Team `type` = `in`/`out` only, unsigned `qtyDus`, `referenceId`; no `note`, no store name (product screen shows both) |
| 7 | `POST /orders` | `createOrder` | `POST /orders` | ❌ | See §3: `customerName` vs `storeId`, `orderDate` vs `deliveryDate`, payment method chosen **at order** vs **at delivery** |
| 8 | `GET /orders` | orders screen | `GET /orders` | ⚠️ | Team items have no `pricePerDus`/subtotal; no `cancelled` status; filter by `customerName` |
| 9 | `POST /orders/{id}/deliver` | `deliverOrder` | same path | ⚠️ | Team body `{ deliveryDate? }`, returns `stockAfter[]`; app/draft body `{ method }` |
| 10 | `PATCH /orders/{id}/payment` | `recordPayment` | `POST /payments/:id/entries` | ❌ | Team: flip to `lunas` in full only. App: **partial instalments** (and FIFO per-store payment) |
| 11 | `GET /receivables` | bon screen | `GET /bons` | ⚠️ | Team: one row **per order**, full `amountRp`. App: one row **per store**, remaining after partial payments, `oldestDays` |
| 12 | `GET /dashboard/summary` | home screen | `GET /dashboard` | ⚠️ | Team: totals in **dus**, `salesByProduct`, `stockByProduct`, daily `salesTrend`, `from`/`to`/`category`. App: weekly sales in **rupiah**, last 7 vs prev 7 days, next-delivery orders, overdue count, bon store count |
| 13 | `GET /predictions/stock` | placeholder forecast on home | ➕ missing | ➕ | Add. Replaces the placeholder |
| 14 | `POST /chat` | assistant screen (demo answers) | ➕ out of scope | ➕ | Add. Needs chat tables + `customerRef` mapping |
| 15 | `GET /chat/history` | — | ➕ missing | ➕ | Add |

### In the app / draft but **not** in the team contract

| Feature | Used by | Proposal for team v1.3 |
|---|---|---|
| Edit product (`updateProduct`) | stock drawer | `PATCH /products/{productId}` |
| Product detail | `/stok/[id]` | `GET /products/{productId}` |
| Stores: list / detail / create (`addStore`) | `/toko/[id]`, new-order drawer | `GET/POST /stores`, `GET /stores/{storeId}` |
| Order detail | `/pesanan/[id]` | `GET /orders/{orderId}` |
| Cancel order (`cancelOrder`) | order screen | `POST /orders/{orderId}/cancel` + status `dibatalkan` |
| Stock shortage pre-check (`shortagesFor`) | delivery dialog | `GET /orders/{orderId}/shortages` (or skip, rely on code 14) |
| Recount (`adjustStock`) | stock drawer | `POST /stock/adjust` (see §3 D4) |
| Partial bon payment / pay store's bons | order + store screens | see §3 D3 |
| Categories table | (your decision) | `GET/POST /categories`; `category` stays a **name** in product payloads |
| Audit log | (your decision) | `GET /audit-log` |
| Current user | app shell | `GET /auth/me` |

---

## 3. Behaviour conflicts — decisions needed

| # | Conflict | Team v1.2 | App today | Recommendation |
|---|---|---|---|---|
| D1 | **When is cash/bon chosen?** | At order (`POST /orders.paymentMethod`); cash = `lunas` immediately | At delivery (pay dialog) | **Follow team**: choose at order, payment record created at order. Simpler for owner, matches team flow. FE moves the cash/bon choice into the new-order drawer |
| D2 | **Customer identity** | free-text `customerName` | `stores` table, `storeId` | **Keep stores**, accept `customerName` and find-or-create the store by name (case-insensitive). Return `storeId` too. Stores are also needed for `customerRef` (`TOKO-001`) in chat anonymisation |
| D3 | **Bon payments** | only full → `lunas` | partial instalments + split across a store's bons | **Propose partial to team** as an addition: keep `PATCH /orders/{id}/payment` (full), add `POST /orders/{id}/payments { amountRp }`. Schema already supports both |
| D4 | **Stock correction** | `stock/out` (subtract qty, note) | recount to counted total | **Support both**: `stock/out` per team; recount as `POST /stock/adjust { productId, countedDus }` proposed to team. Ledger types become `initial`, `in`, `out`, `delivery`, `adjust`; API maps to `in`/`out` for `GET /stock/movements` |
| D5 | **Order date** | `orderDate` only | `deliveryDate` (Wed/Fri scheduling) | Keep both: `orderDate` = when ordered (default today), add `deliveryDate` (planned). Deliver endpoint's `deliveryDate` = actual date |
| D6 | **Cancelled orders** | not modelled | `cancelled` status | Propose `dibatalkan` status + cancel endpoint to team |
| D7 | **Product size & units/dus** | not modelled (size inside name) | `size`, `unitsPerDus` fields | ~~Keep as optional extra fields~~ → **Revised 2026-11-27: follow team** (size in the name, no units/dus). The FE product form dropped both fields |
| D8 | **Dashboard numbers** | dus-based, daily trend | rupiah-based, weekly, last-7 comparison | Return team fields **plus** app fields (`salesRp`, `weeklySalesRp`, `nextDelivery`, `overdueDeliveries`, `bonStoreCount`) |

---

## 4. Error code mapping (draft → team)

| Draft code | Team code | HTTP |
|---|---|---|
| missing field | `11` | 400 |
| bad format / qty ≤ 0 / bad date | `12` | 400 |
| `NOT_FOUND` | `13` | 404 |
| `INSUFFICIENT_STOCK` | `14` | 409 |
| bad payment method | `15` | 400 |
| bon already lunas | `16` | 409 |
| bad login | `17` | 401 |
| `UNAUTHENTICATED` | `18` | 401 |
| AI down / quota | `19` | 503 / 429 |
| order already delivered | `20` | 409 |
| `INTERNAL` | `99` | 500 |
| **no team code**: duplicate name (store, product, category) | propose `21` | 409 |
| **no team code**: order cancelled / not deliverable | propose `22` | 409 |
| **no team code**: recount equals current stock | propose `23` | 400 |
| **no team code**: payment exceeds remaining bon | propose `24` | 400 |

`INSUFFICIENT_STOCK` detail: team puts the product list only in `responseMessage` ("…tersedia 5 dus, diminta 10 dus") with `data: null`. The delivery dialog needs structured shortages → propose `data: { shortages: [...] }` on code 14.

---

## 5. Impact on my draft schema (`DB_SCHEMA.md`)

| Change | Why |
|---|---|
| `profiles.username` (unique) | Team login uses username; `/auth/login` resolves username → Supabase Auth email, calls `signInWithPassword`, returns Supabase `access_token` as `token` and `expires_in` as `expiresIn`. Route handlers verify the Bearer JWT |
| `stores.code` (unique, `TOKO-001`…) | `customerRef` for chat anonymisation |
| `orders.order_date` (date) + keep `delivery_date` | D5 |
| `orders.payment_method` at creation; `payments` row created with the order | D1 |
| `order_status`: `dipesan`, `dikirim`, `dibatalkan` | team naming + D6 |
| `movement_type`: add `out` | D4 |
| New `chat_sessions` (`id`, `user_id`, `created_at`) and `chat_messages` (`id`, `session_id`, `question`, `answer`, `intent`, `answer_type`, `created_at`) | endpoints 14–15 |
| Optional `prediction_runs` cache | endpoint 13, avoid calling the AI service on every dashboard load (optional) |

Everything else in the draft schema (ledger, frozen prices, categories, audit log, digits-only phone, unique products) is compatible with the team contract.

---

## 6. Small issues in the team document

- File is named v1.2 but the history table only lists `1.0.0` (17-11-2026).
- §3.3 sample shows `productId: "P001"` while the type says `string(36)`; say UUID explicitly.
- §3.7 `paymentStatus` returned at order time is `lunas` for cash before delivery; confirm that's intended (D1).
- §3.11 `receivables` has no `remainingRp`; needed if partial payments are accepted (D3).
- §4.2 lists code `12` for both bad format and HTTP 415.
- No endpoint returns the store/customer list, yet orders reference customers by name.
