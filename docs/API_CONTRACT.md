# BYN Jaya Perkasa Grosir — Backend API Contract (Full-Stack side)

| Item | Value |
|---|---|
| Based on | Team contract `API_Contract_A26-CS018_v1.2` (A26-CS018) |
| This revision | **v1.6 draft (Full-Stack)** — 2026-12-17 |
| Scope | Frontend ↔ Backend (Next.js route handlers). AI service (FastAPI) endpoints are unchanged from v1.2 §4 |
| Implementation | All endpoints below, up to [v1.6], are implemented in `app/api/v1/` (see `docs/BACKEND.md`) |
| Status | Endpoints **1–15** follow v1.2 exactly (only optional fields added). Endpoints marked **[v1.3]** to **[v1.6]** are Full-Stack proposals, need team approval |

Rule for compatibility: nothing in v1.2 is renamed or removed. Additions are **optional request fields** or **extra response fields**, so any client written against v1.2 keeps working.

---

## 1. Conventions (from v1.2)

- JSON only, prefix `/api/v1/`. Other `Content-Type` → HTTP 415.
- Every endpoint except `POST /auth/login` (and `POST /auth/refresh`) needs `Authorization: Bearer {token}`.
- Response is always:
  ```json
  { "responseMessage": "Data berhasil diambil.", "responseCode": "00", "data": { } }
  ```
  `data` is `null` on failure. `responseMessage` is Indonesian and safe to show in a toast.
- Success is HTTP **200** (also for creates).
- Dates `YYYY-MM-DD`, times ISO 8601 with offset (`2026-11-18T09:00:00+07:00`), business timezone **Asia/Jakarta**.
- Quantities: integer dus. Money: integer rupiah, field names end in `Rp`.
- IDs: UUID strings (36 chars).
- Lists: query `page` (default 1), `limit` (default 20, max 100) → `data: { items, page, limit, total }`.
- Status values: order `status` = `dipesan` | `dikirim` | `dibatalkan` [v1.3]; `paymentStatus` = `lunas` | `bon`; `paymentMethod` = `cash` | `bon`.

## 2. Response codes

| Code | Meaning | HTTP |
|---|---|---|
| 00 | Berhasil | 200 |
| 11 | `[nama_field]` tidak boleh kosong | 400 |
| 12 | Format `[nama_field]` tidak valid | 400 |
| 13 | Data tidak ditemukan | 404 |
| 14 | Stok tidak mencukupi | 409 |
| 15 | Metode pembayaran tidak valid (cash / bon); **[v1.5]** also `bon` for a store of type `toko` | 400 |
| 16 | Pesanan sudah lunas | 409 |
| 17 | Username atau password salah | 401 |
| 18 | Token tidak valid atau kedaluwarsa | 401 |
| 19 | Layanan AI tidak tersedia / kuota habis | 503 / 429 |
| 20 | Pesanan sudah dikirim | 409 |
| 99 | Kesalahan internal server | 500 |
| **21** [v1.3] | Data dengan nama ini sudah ada (produk, toko, kategori) | 409 |
| **22** [v1.3] | Pesanan sudah dibatalkan | 409 |
| **23** [v1.3] | Hasil hitung sama dengan stok tercatat | 400 |
| **24** [v1.3] | Jumlah bayar melebihi sisa bon | 400 |
| **25** [v1.4] | Data punya riwayat, tidak bisa dihapus (arsipkan saja) | 409 |
| **26** [v1.6] | Hanya owner yang boleh melakukan ini | 403 |
| **27** [v1.6] | Penyimpanan file (R2) tidak tersedia | 503 |

AI service codes 14/15 are mapped to **19** (v1.2). AI code 13 (history too short) is handled per product, see 3.13.

---

## 3. Endpoints from v1.2

Fields marked **+** are v1.3 additions (optional in requests, extra in responses).

### 3.1 `POST /auth/login`
Request: `username` string(50) *, `password` string(100) *.

```json
{
  "responseMessage": "Login berhasil.",
  "responseCode": "00",
  "data": {
    "token": "eyJhbGciOi...",
    "expiresIn": 3600,
    "refreshToken": "v1.Mr5...",
    "user": { "userId": "uuid", "username": "owner", "name": "Owner", "role": "owner" }
  }
}
```
+ `refreshToken`, `user`. The backend checks the password hash in `profiles` and signs its own HS256 tokens. The access token lasts 3600 s and the refresh token 30 days; use 3.R1 to renew.
Codes: 00, 11, 17, 99.

### 3.2 `GET /products`
Query: `category` (name), `search` (name), `page`, `limit`, **+** `categoryId`, **+** `lowStock` (`true`).

`items[]`:

| Field | Type | Notes |
|---|---|---|
| productId | string | |
| name | string | |
| category | string | category name |
| unit | string | always `dus` |
| stockDus | integer | current stock |
| minStockDus | integer | |
| pricePerDusRp | integer | |
| lowStock | boolean | `stockDus < minStockDus` |
| **+** categoryId | string | |
| **+** reservedDus | integer | in `dipesan` orders |
| **+** availableDus | integer | `stockDus − reservedDus` (can be negative) |
| **+** stockStatus | string | `aman` (≥ minimum), `menipis` (below minimum), `habis` (0) — same rule as the FE |

Sorted by `name`. Codes: 00, 18, 99.

### 3.3 `POST /products`
Request: `name` string(100) *, `category` string(50) *, `initialStockDus` integer ≥ 0 *, `minStockDus` integer ≥ 0 (default 0), `pricePerDusRp` integer > 0 *. The size is part of `name` (e.g. "Air Mineral Gelas 240 ml"); there is no separate size field.

- `category` is matched by name (case-insensitive); a new name creates the category.
- Same `name` as an existing product (case-insensitive, trimmed) → **21** "Produk dengan nama ini sudah ada."
- Stock > 0 writes an `initial` stock movement.

Return: `productId`, `stockDus`. Codes: 00, 11, 12, 18, **21**, 99.

### 3.4 `POST /stock/in`
Request: `productId` *, `qtyDus` integer > 0 *, `note` string(200).
Return: `productId`, `stockDus` (after), `movementId`. Codes: 00, 11, 12, 13, 18, 99.

### 3.5 `POST /stock/out`
Request: `productId` *, `qtyDus` integer > 0 *, `note` string(200) (e.g. "Barang rusak").
More than current stock → **14**, nothing written.
Return: `productId`, `stockDus`, `movementId`. Codes: 00, 11, 12, 13, 14, 18, 99.

### 3.6 `GET /stock/movements`
Query: `productId`, `from`, `to` (YYYY-MM-DD), `page`, `limit`, **+** `source` (comma list).

`items[]`:

| Field | Type | Notes |
|---|---|---|
| movementId | string | |
| productId | string | |
| type | string | `in` or `out` |
| qtyDus | integer | always positive |
| referenceId | string \| null | orderId for deliveries |
| createdAt | string | |
| **+** source | string | `initial` \| `in` \| `out` \| `delivery` \| `adjust` |
| **+** productName | string | |
| **+** customerName | string \| null | store name for deliveries |
| **+** note | string \| null | |
| **+** createdBy | `{ userId, name }` \| null | |

`adjust` maps to `in` or `out` by sign. Newest first. Codes: 00, 12, 18, 99.

### 3.7 `POST /orders`
Request:

| Field | Type | Req | Notes |
|---|---|---|---|
| customerName | string(100) | * | store name. Matched case-insensitively; unknown name creates the store (**[v1.5]** as `toko`) |
| **+** storeId | string(36) | | if sent, used instead of `customerName` (which may then be empty) |
| orderDate | string(10) | * | default today if omitted [v1.3 relaxes required] |
| **+** scheduledDeliveryDate | string(10) | | planned delivery (Wed/Fri), ≥ `orderDate` |
| paymentMethod | string(10) | * | `cash` or `bon`, else **15** (empty → **11**). **[v1.5]** `bon` only for an `agen`; a `toko` → **15** |
| items[] | array | * | ≥ 1 item, no duplicate `productId` (→ 12) |
| items[].productId | string(36) | * | must exist (→ 13) |
| items[].qtyDus | integer | * | > 0 |

Behaviour: price per dus is copied from the product (client never sends price). Stock is not reduced (3.9 does that). A payment record is created now: `cash` → paid in full (`lunas`), `bon` → unpaid (`bon`).

Return: `orderId`, `status` (`dipesan`), `paymentMethod`, `paymentStatus`, `totalRp`, **+** `storeId`, **+** `customerName`.
Codes: 00, 11, 12, 13, 15, 18, 99.

### 3.8 `GET /orders`
Query: `status`, `paymentStatus`, `customerName` (contains), `from`, `to` (on `orderDate`), `page`, `limit`, **+** `storeId`, **+** `scheduledFrom` / `scheduledTo`, **+** `sort` (`orderDate` default desc, `scheduledDeliveryDate` asc).

`items[]`: `orderId`, `customerName`, `orderDate`, `status`, `paymentStatus`, `totalRp`, `items[]` (`productId`, `productName`, `qtyDus`), and:

| **+** Field | Type |
|---|---|
| storeId | string |
| scheduledDeliveryDate | string \| null |
| deliveredDate | string \| null |
| paymentMethod | string |
| paidRp | integer |
| remainingRp | integer |
| totalDus | integer |
| items[].pricePerDusRp | integer |
| items[].subtotalRp | integer |
| createdAt | string |

Codes: 00, 12, 18, 99.

### 3.9 `POST /orders/{orderId}/deliver`
Request: `deliveryDate` (actual date, default today).
One transaction: check **all** items against stock; if any is short → **14**, nothing changes (message lists the products: "Stok tidak mencukupi untuk X (tersedia 5 dus, diminta 10 dus)."). Otherwise write `delivery` movements and set `status = dikirim`.
Return: `orderId`, `status` (`dikirim`), `stockAfter[]` (`productId`, `stockDus`).
Codes: 00, 13, 14, 18, 20, **22**, 99.

### 3.10 `PATCH /orders/{orderId}/payment`
Request: `paymentStatus` = `lunas` *, `paidDate` (default today).
Pays the **whole remaining** amount. Already lunas (incl. any cash order) → **16**. Cancelled → **22**.
Return: `orderId`, `paymentStatus` (`lunas`), `totalBonRp` (all unpaid bon after this).
Codes: 00, 11, 12, 13, 16, 18, **22**, 99.

### 3.11 `GET /receivables`
Query: `page`, `limit`, **+** `storeId`.
Lists orders with `paymentStatus = bon` (not cancelled), oldest first.

`data`: `totalBonRp`, `items[]` (`orderId`, `customerName`, `amountRp`, `orderDate`) and **+** `storeId`, **+** `paidRp`, **+** `remainingRp`, **+** `ageDays`, **+** `status`.
`totalBonRp` = sum of `remainingRp`. Codes: 00, 18, 99.

### 3.12 `GET /dashboard/summary`
Query: `from` (default 30 days ago), `to` (default today), `category`.

v1.2 fields: `totalOrders`, `totalSoldDus`, `totalBonRp`, `lowStockCount`, `salesByProduct[]` (`productId`, `productName`, `soldDus`), `stockByProduct[]` (`productId`, `productName`, `stockDus`, `minStockDus`), `salesTrend[]` (`date`, `soldDus`).

**+** fields for the home screen and sidebar badges (not affected by `from`/`to`):

| Field | Type | Notes |
|---|---|---|
| totalStockDus | integer | |
| productCount | integer | |
| salesRp | integer | delivered value in `from`–`to` |
| salesLast7DaysRp / salesPrev7DaysRp | integer | |
| weeklySalesRp[] | `{ weekStart, totalRp, current }` | last 6 Monday-weeks |
| salesTrend[].salesRp | integer | added to each trend point |
| pendingDeliveries | integer | orders `dipesan` |
| overdueDeliveries | integer | `dipesan` with `scheduledDeliveryDate` < today |
| nextDelivery | `{ date, orders[] }` \| null | orders as in 3.8 |
| bonStoreCount | integer | stores with unpaid bon |
| lowStock[] | products as in 3.2 | |

Also returns the resolved `from` / `to`. Sales = orders delivered in the period (cancelled excluded). Codes: 00, 12, 18, 99.

### 3.12b Dashboard charts
Same paths as the FastAPI dashboard template, served by Next.js from the database. FastAPI only supplies the forecast (`POST /predict/stock/weekly`). Each returns `data: { data, meta }`.

| Endpoint | Query |
|---|---|
| `GET /dashboard/stock/summary` | |
| `GET /dashboard/stock/product-ranking` | `startDate` *, `endDate` *, `sort`, `limit` |
| `GET /dashboard/stock/monthly-demand-heatmap` | `year` *, `month`, `productId` |
| `GET /dashboard/stock/available-vs-prediction` | `horizonWeeks` 1–2, `sortBy`, `productId`, `limit` |
| `GET /dashboard/finance/summary` | |
| `GET /dashboard/finance/sales-trend` | `startDate` *, `endDate` *, `storeType` |
| `GET /dashboard/finance/payment-methods` | `startDate` *, `endDate` *, `storeType`, `groupBy` |
| `GET /dashboard/finance/receivables/aging` | `startDate`, `endDate`, `bucketFilter` |

- Demand = dus ordered by `orderDate`, cancelled excluded. Sales = delivered orders by `deliveredDate`.
- "This week" = the last 7 days, compared with the 7 days before. A delta is `null` when the earlier value is 0.
- Forecast input = the last four complete Monday–Sunday weeks; the forecast starts next Monday. If the AI service fails, the prediction is `null` (`predictionStatus: "unavailable"`) and the rest is still returned with code 00.
- Bon age counts from `orderDate`, as in 3.11.

### 3.13 `GET /predictions/stock`
Query: `horizonDays` 1–30 (default 7), `category`.
Backend builds `salesHistory` per product from daily delivered dus and calls AI 4.2 (timeout 15 s).
Return as v1.2: `generatedAt`, `horizonDays`, `modelName`, `modelVersion`, `predictions[]` (`productId`, `productName`, `currentStockDus`, `predictedDemandDus`, `recommendedRestockDus`, `stockStatus`), **+** `insufficientHistory[]` (`productId`, `productName`, `entries`): products with fewer than 14 history days are left out of the AI request instead of failing the whole call. If no product qualifies, the AI service is not called and `modelName` / `modelVersion` are `null`.
Codes: 00, 12, 18, 19, 99.

### 3.14 `POST /chat`
Request: `sessionId` (uuid, optional), `question` string(500) *.
Backend picks the context the question needs (stock, receivables, sales summary), sends store names as `customerRef` (`TOKO-001`…), calls AI 4.3 (timeout 30 s), swaps codes back to store names, stores the Q&A.
The AI service accepts at most 50 entries per list, so the backend sends the products named in the question, or else the 50 lowest against their minimum stock (negative stock as 0), and the 50 largest receivables. Store names typed in the question are sent as codes too; a named store without bon is sent with `totalBonRp` 0.
Return: `sessionId`, `answer`, `intent`, `answerType`, `createdAt`. Codes: 00, 11, 18, 19, 99.

### 3.15 `GET /chat/history`
Query: `sessionId`, `page`, `limit`. Oldest first within a session.
`items[]`: `sessionId`, `question`, `answer`, `answerType`, `createdAt`, **+** `intent`. Codes: 00, 12, 18, 99.

---

## 4. Additional endpoints [v1.3] (needed by the current FE)

| # | Endpoint | Purpose / body | Return | Codes |
|---|---|---|---|---|
| R1 | `POST /auth/refresh` (no auth header) | `{ refreshToken }` | same as 3.1 | 00, 11, 18 |
| R2 | `GET /auth/me` | current user | `{ userId, username, name, role }` | 00, 18 |
| C1 | `GET /categories` | dropdown + filter | `items[]`: `categoryId`, `name`, `productCount` (not paginated) | 00, 18 |
| C2 | `POST /categories` | `{ name }` | `{ categoryId, name }` | 00, 11, 21 |
| C3 | `PATCH /categories/{categoryId}` | `{ name }` rename | `{ categoryId, name }` | 00, 11, 13, 21 |
| P1 | `GET /products/{productId}` | product page | product as in 3.2 + `createdAt`, `updatedAt`, `createdBy`, `updatedBy` | 00, 13, 18 |
| P2 | `PATCH /products/{productId}` | any of `name`, `category`, `pricePerDusRp`, `minStockDus` (not stock) | product as in P1 | 00, 12, 13, 21 |
| S1 | `POST /stock/adjust` | Friday recount `{ productId, countedDus ≥ 0, note? }`; server writes the difference (default note "Hitung ulang stok") | `{ productId, stockDus, movementId, diffDus }` | 00, 11, 12, 13, 23 |
| T1 | `GET /stores` | `search`, `hasBon`, `page`, `limit` | `items[]`: `storeId`, `code`, `name`, `area`, `phone`, `notes`, `outstandingRp`, `openBonCount`, `oldestBonDays` | 00, 18 |
| T2 | `GET /stores/{storeId}` | store page | store as in T1 + `createdAt` | 00, 13 |
| T3 | `POST /stores` | `{ name*, area, phone, notes }`; phone normalised to digits (`0812-0000-1101` → `081200001101`, `62…` → `0…`, 8–15 digits else 12) | store as in T1 | 00, 11, 12, 21 |
| T4 | `PATCH /stores/{storeId}` | same fields as T3 | store as in T1 | 00, 12, 13, 21 |
| O1 | `GET /orders/{orderId}` | order page | order as in 3.8 + `payments[]` (`paymentId`, `amountRp`, `paidDate`, `createdBy`), `createdBy`, `deliveredBy`, `cancelledBy`, `cancelledAt` | 00, 13 |
| O2 | `POST /orders/{orderId}/cancel` | only `dipesan` | `{ orderId, status: "dibatalkan" }` | 00, 13, 20, 22 |
| O3 | `GET /orders/{orderId}/shortages` | pre-check before deliver dialog | `items[]`: `productId`, `productName`, `needDus`, `haveDus` (empty = OK) | 00, 13 |
| B1 | `POST /orders/{orderId}/payments` | partial bon payment `{ amountRp > 0, paidDate? }` | `{ orderId, paymentStatus, paidRp, remainingRp, totalBonRp }` | 00, 11, 12, 13, 16, 22, 24 |
| B2 | `POST /stores/{storeId}/payments` | pay a store's bons oldest first `{ amountRp, paidDate? }` | `{ storeId, outstandingRp, orders[]: { orderId, paidRp, remainingRp, paymentStatus } }` (only orders touched) | 00, 11, 12, 13, 16 (no bon), 24 |
| B3 | `GET /receivables/by-store` | bon screen, `search`, `page`, `limit`; sorted by `outstandingRp` desc | `totalBonRp`, `items[]`: `storeId`, `customerName`, `area`, `outstandingRp`, `openBonCount`, `oldestBonDays` | 00, 18 |
| L1 | `GET /audit-log` | `entity` (`category`\|`product`\|`store`), `entityId`, `from`, `to`, `page`, `limit` | `items[]`: `auditId`, `entity`, `entityId`, `action` (`create`\|`update`), `changes` (`{ field: { from, to } }`), `changedBy`, `changedAt` | 00, 12, 18 |
| D1 | `POST /dev/seed` | dev/staging only: wipe + load demo data (port of `lib/seed.ts`); **404 in production** | `{ products, stores, orders }` counts | 00, 13 |

Logout: FE drops the tokens (stateless Bearer); optional `POST /auth/logout` revokes the refresh token.

### 4.1 Archive, delete, and order edits [v1.4]

These back FE actions that already exist on demo data: archive/delete for products and stores, and editing or reverting an order's status. Decisions below follow the FE's current behaviour; flag anything you'd rather do differently.

| # | Endpoint | Purpose / body | Return | Codes |
|---|---|---|---|---|
| P3 | `PATCH /products/{productId}` (extend P2) | optional `archived` boolean; `true` hides the product from the active stock list and order pickers, stock + history stay intact | product as in P1 + `archived` | 00, 12, 13, 21 |
| P4 | `GET /products` (extend 3.2) | optional query `archived` (`false` default = active only, `true` = archived only, omit = all); add `archived` to each item | as 3.2 + `archived` | 00, 12, 18 |
| P5 | `DELETE /products/{productId}` | permanent delete, only if the product has **never been in any order**; removes its stock movements too | `{ productId }` | 00, 13, 18, **25** |
| T5 | `PATCH /stores/{storeId}` (extend T4) | optional `archived` boolean; hides from active list + order store picker | store as in T1 + `archived` | 00, 12, 13, 21 |
| T6 | `GET /stores` (extend T1) | optional query `archived` (same rule as P4); add `archived` to each item | as T1 + `archived` | 00, 12, 18 |
| T7 | `DELETE /stores/{storeId}` | permanent delete, only if the store has **no orders and no payments** | `{ storeId }` | 00, 13, 18, **25** |
| O4 | `PATCH /orders/{orderId}` | edit a pending order (only `status === "dipesan"`): `scheduledDeliveryDate?` (`null` clears it), `items[]?` (replaces the whole list; ≥1, no duplicate `productId`, `qtyDus > 0`). **Price rule:** an item already on the order keeps its original `pricePerDusRp`; a new item uses the product's current price. **Bill:** `amountRp` follows the new total; a cash order stays paid in full; a bon whose new total is below what's already paid → **24** | order as in O1 | 00, 11, 12, 13, 18, 20, 22, 24 |
| O5 | `POST /orders/{orderId}/revert-delivery` | undo a delivery (only `status === "dikirim"`): reverse the `delivery` movements (record as `delivery` movements with positive qty + note `Pengiriman dibatalkan`, so history stays auditable), clear `deliveredDate`, set `status = dipesan`. The bill is **not** touched (see notes). `dipesan` → 20, `dibatalkan` → 22 | `{ orderId, status: "dipesan", stockAfter[] }` | 00, 13, 18, 20, 22 |
| O6 | `POST /orders/{orderId}/reopen` | reopen a cancelled order (only `status === "dibatalkan"`): set `status = dipesan`, no stock change; the bill voided by O2 is active again. `dipesan` → 22, `dikirim` → 20 | `{ orderId, status: "dipesan" }` | 00, 13, 18, 20, 22 |

Notes:
- Delete (P5, T7) is blocked with **25** when history exists; the FE then offers archive instead.
- O5 is the one touching stock and payment together, so it must run in one transaction. If that's too costly, say so and the FE will drop it.

Backend decisions (implemented):
- **`archived` filter (P4, T6):** `false` = active only, `true` = archived only, **omitted = all**. So a v1.2 client sees archived items too; the FE stock and customer pages need both counts anyway. Pass `archived=false` for order pickers.
- **O5 keeps the bill.** In the FE demo model the bill is created at delivery, so reverting removes it. In the API the bill is created with the order (3.7, cash/bon chosen there) and delivery never touches it, so undoing a delivery leaves the bill and any payments as they are. Stock + order status still change in one transaction.
- **O6 un-voids the bill** that O2 voided, so a reopened bon shows up in `/receivables` again and can be paid.
- **Error codes for a wrong status:** there's no "not delivered" / "not cancelled" code, so O5 and O6 reuse 20 / 22 with a message that names the actual state.
- **DB:** `products.archived` and `stores.archived` (boolean, default false), and the `stock_movements_sign` check now allows a positive `delivery` row when it has a note (migration `0002`).

### 4.2 Store type: toko / agen [v1.5]

Customers are split into two types. A **toko** pays lunas only (cash). An **agen** may also take **bon** (tempo: the existing bon flow, partial payments, no due date).

| # | Endpoint | Purpose / body | Return | Codes |
|---|---|---|---|---|
| T8 | `POST /stores`, `PATCH /stores/{storeId}` (extend T3 / T4) | optional `type`: `toko` (default on create) or `agen`; other values → 12, `null` on PATCH → 11 | store as in T1 + `type` | 00, 11, 12, 13, 21 |
| T9 | `GET /stores`, `GET /stores/{storeId}` (extend T1 / T2) | optional query `type` (`toko` \| `agen`, omit = all); add `type` to each store | as T1 / T2 + `type` | 00, 12, 13, 18 |
| O7 | `POST /orders` (extend 3.7) | `paymentMethod: "bon"` for a `toko` → **15** "Pelanggan toko hanya bisa bayar lunas (cash). Bon/tempo hanya untuk agen." Checked after the items, so 12 / 13 for items come first. An unknown `customerName` creates a `toko`, so its first order must be `cash` (or create it as `agen` with T3 first) | as 3.7 | 00, 11, 12, 13, 15, 18, 99 |

Backend decisions (implemented):
- **Existing stores become `toko`** (migration `0003`, column default). Their existing bon is not touched: it stays in `/receivables` and can be paid with B1 / B2 / 3.10 as before. Only **new** bon orders are refused.
- **agen → toko is allowed while bon is open**, for the same reason; the type only gates new bon orders. Reopening (O6) an old cancelled bon order also keeps it bon.
- **Reuses code 15** (wrong payment method) instead of adding a new code.
- `code` stays `TOKO-xxx` for both types (it is only the anonymous id sent to the AI service).
- FE: store form needs a toko / agen picker; the new-order form shows **Bon** only when the picked store is an `agen`; customer list can filter by type.

---

## 5. FE coverage — every current action has an endpoint

| FE (screen / `lib/store.tsx`) | Endpoint(s) |
|---|---|
| Login screen | 3.1 (field label changes from Email to **Username**), R1, R2 |
| App shell badges (pengiriman, bon) | 3.12 `pendingDeliveries`, `bonStoreCount` |
| Home (`/`) | 3.12, 3.13 (replaces placeholder forecast) |
| Stock list (`/stok`) | 3.2, C1 |
| `addProduct` | 3.3 |
| `updateProduct` | P2 |
| Arsip / aktifkan produk, filter arsip (`/stok`, `/stok/[id]`) | P3, P4 |
| Hapus produk (tanpa riwayat pesanan) | P5 |
| Product page (`/stok/[id]`) | P1, 3.6 `?productId=` |
| `addStockIn` | 3.4 |
| `adjustStock` (recount) | S1 |
| Barang keluar (new FE action, rusak/hilang) | 3.5 |
| Orders list (`/pesanan`) | 3.8 |
| Order page (`/pesanan/[id]`) | O1 |
| `createOrder` + new-order drawer | 3.7 (cash/bon choice **moves here**), T1 for the store picker |
| `addStore` (inline in drawer) | T3, or implicitly via 3.7 `customerName` |
| `cancelOrder` | O2 |
| Ubah pesanan belum dikirim | O4 |
| Urungkan kirim (terkirim → belum dikirim) | O5 |
| Buka kembali pesanan batal | O6 |
| Delivery (`/pengiriman`) | 3.8 `?status=dipesan&sort=scheduledDeliveryDate`, O3 |
| `deliverOrder` | 3.9 (no payment method any more; it was chosen in 3.7) |
| `recordPayment` (pay one bon, part or full) | B1, or 3.10 for "Lunasi" |
| Bon list (`/bon`) | B3 |
| Store page (`/toko/[id]`) | T2, 3.8 `?storeId=`, 3.11 `?storeId=` |
| `recordStorePayment` | B2 |
| Arsip / aktifkan / hapus toko, filter arsip (`/pelanggan`, `/toko/[id]`) | T5, T6, T7 |
| Assistant (`/asisten`) | 3.14, 3.15 |
| `resetDemo` | D1 |

### FE changes required by v1.2

1. Login asks for username, stores `token` + `refreshToken`, sends `Authorization: Bearer`.
2. Cash/bon is chosen when creating the order; the deliver dialog only confirms delivery (and date).
3. Status labels: `dipesan` / `dikirim` / `dibatalkan`, `lunas` / `bon`.
4. Read `responseCode` (not HTTP status alone) to branch; show `responseMessage`.
5. Lists are paginated (`limit` max 100).

---

## 6. Points to raise with the team (for v1.2 → v1.3)

1. Accept the **[v1.3]** endpoints and codes 21–24.
2. Payment record is created at order time (v1.2 §3.7); a cancelled order's payment is voided and leaves receivables/sales.
3. Partial bon payments (B1, B2) alongside full `PATCH …/payment`.
4. `orderDate` vs `scheduledDeliveryDate` vs `deliveryDate` (actual, 3.9).
5. AI 4.2 code 13 handled per product (`insufficientHistory[]`) rather than failing 3.13.
6. Token lifetime is 3600 s + a 30-day refresh token instead of the 86400 in the sample.
7. Doc fixes: history table says 1.0.0 for a v1.2 file; samples use `P001` while IDs are UUID; §4.2 uses code 12 for HTTP 415.
8. **[v1.4]** Archive/delete for products and stores (P3–P5, T5–T7) and order edit/revert/reopen (O4–O6), plus code **25**. Delete only when there's no history, otherwise archive. Order edit keeps existing lines' original price. Revert-delivery restores stock in one transaction and leaves the bill alone (it belongs to the order, not the delivery).
9. **[v1.5]** Store type `toko` / `agen` (4.2): toko pays lunas only, agen may take bon (tempo). Existing stores become toko and keep their open bon.

## Payment reversal [v1.6]

`POST /orders/{orderId}/payments/reverse`, owner only.

| Field | Required | Notes |
|---|---|---|
| `reason` | yes | max 200 characters |
| `paymentId` | no | one payment entry; without it, every active entry of the order is reversed |

Entries are kept with who, when and why, but no longer count as paid, so the order goes back to bon.

Returns `orderId`, `reversedCount`, `paymentStatus`, `paidRp`, `remainingRp`, `totalBonRp`.
Codes: 00, 11, 12, 13, 18, 23 (nothing to reverse), 26, 99.

---

## Import (Unggah) [v1.6]

Owner only (code 26). `{entity}` is `products`, `stores` or `orders`.

| Endpoint | Request | Returns |
|---|---|---|
| `GET /import/{entity}/template` | `format=xlsx\|csv` | file |
| `POST /import/{entity}/uploads` | `{ fileName, sizeBytes }` (max 5 MB, `.csv` / `.xlsx`) | `importId`, `uploadUrl`, `expiresAt` |
| `POST /import/{entity}/preview` | `{ importId }` | counts, `previouslyImportedAt`, `rows[]` |
| `POST /import/{entity}/commit` | `{ importId }` | `insertedCount`, `stockAddedCount`, `totalAddedDus`, `skippedCount`, `message` |

`PUT` the file to `uploadUrl` (Cloudflare R2, valid 5 minutes) before calling preview. Each upload can be saved once; a repeat returns 21. Files are deleted after 90 days.
