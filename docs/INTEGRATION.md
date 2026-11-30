# FE ↔ API integration guide

For: FE (Davin) · From: Full-Stack (Zaky) · Date: 2026-11-27

This guide explains how to switch the UI from demo data in `localStorage` (`lib/store.tsx` + `lib/seed.ts`) to the real backend under `/api/v1`. For every screen and action it lists which endpoint replaces what, plus references for page guarding. The implementation is yours; nothing in the UI has been changed.

Related docs: [`API_CONTRACT.md`](./API_CONTRACT.md) (every field), [`BACKEND.md`](./BACKEND.md) (running the backend), and the live reference at `/docs`.

---

## 0. Suggested order of work

1. **Run the backend** and explore `/docs` (§1).
2. **API client**: one small fetch wrapper (§3).
3. **Login + page guarding** (§4). After this step the app logs in for real, and screens can still show demo data.
4. **Async forms**: `FormDrawer` / `PayDrawer` (§5).
5. **Switch screens one by one** from `useStore()` to API calls (§6). They're independent, so you can merge them one at a time.
6. When nothing uses `useStore()` any more, delete `lib/store.tsx`, `lib/seed.ts` and the `AppState` parts of `lib/domain.ts`.

---

## 1. Run the backend locally

1. `.env.local` in the project root. Ask me for the values, or see `.env.example` and [`BACKEND.md`](./BACKEND.md) §1.
2. `npm ci && npm run db:migrate && npm run db:seed`. The seed creates the login `owner` and six weeks of demo data.
3. `npm run dev`, then open **http://localhost:3000/docs** (asks for `DOCS_USERNAME` / `DOCS_PASSWORD`).
4. In `/docs`: **Auth → Login**, put `data.token` in the Bearer field, and try any endpoint. Every request and response shape is there with examples.

> Tip: generate TypeScript types instead of writing them by hand:
> `curl -u <docs-user>:<docs-pass> localhost:3000/docs/openapi.json -o openapi.json && npx openapi-typescript openapi.json -o lib/api/schema.d.ts`

---

## 2. API basics (applies to every call)

| Rule | Detail |
|---|---|
| Base URL | `/api/v1` (same origin, no CORS) |
| Auth | `Authorization: Bearer <token>` on everything except `POST /auth/login` and `POST /auth/refresh` |
| Response | Always `{ responseMessage, responseCode, data }`. `responseCode === "00"` = success; otherwise `data` is `null` |
| Errors | `responseMessage` is Indonesian and ready for a toast or an inline error. **Branch on `responseCode`**, not on the text |
| Lists | `?page=1&limit=20` (max `limit` **100**) → `data = { items, page, limit, total }` |
| Money | Integer rupiah, names end in `Rp` (`pricePerDusRp`, `totalRp`) |
| Quantities | Integer dus |
| Dates | `YYYY-MM-DD` (`orderDate`, `scheduledDeliveryDate`, `paidDate`); timestamps ISO 8601 with `+07:00` (`createdAt`). `lib/format.ts` already handles both |
| IDs | UUID strings |
| Statuses | order `dipesan` / `dikirim` / `dibatalkan`; payment `lunas` / `bon`; method `cash` / `bon`; stock `aman` / `menipis` / `habis` |

### Response codes → what the UI should do

| Code | HTTP | Meaning | UI |
|---|---|---|---|
| 00 | 200 | OK | |
| 11 | 400 | Required field empty | Inline in the form |
| 12 | 400 | Wrong format / out of range | Inline |
| 13 | 404 | Not found | Detail pages: "… tidak ditemukan" empty state |
| 14 | 409 | Not enough stock | Show message (lists the products); keep the dialog open |
| 15 | 400 | Payment method not `cash` / `bon` | Inline |
| 16 | 409 | Already lunas | Toast, then refetch |
| 17 | 401 | Wrong username / password | Login form error |
| 18 | 401 | Token invalid / expired | Refresh once (`POST /auth/refresh`), else go to `/login` |
| 19 | 503 / 429 | AI service down / quota | Hide or soften the AI card; show message in chat |
| 20 | 409 | Order already delivered | Toast, then refetch |
| 21 | 409 | Name already exists | Inline on the name field |
| 22 | 409 | Order cancelled | Toast, then refetch |
| 23 | 400 | Recount equals current stock | Inline in the recount drawer |
| 24 | 400 | Payment more than remaining bon | Inline in the pay drawer |
| 25 | 409 | [v1.4] Delete blocked: the product / store has history | Toast with `responseMessage`, offer **Arsipkan** instead (§9) |
| 99 | 500 | Server error | Generic toast "Coba lagi" |

---

## 3. API client: what it needs to do

One wrapper (e.g. `lib/api/client.ts`) that every screen uses:

- Prefix `/api/v1`, send JSON, add `Authorization: Bearer <token>`.
- Unwrap the envelope: return `data` when `responseCode === "00"`, otherwise throw an error carrying `responseCode` + `responseMessage`.
- **Token lifecycle.** `POST /auth/login` returns `{ token, expiresIn, refreshToken, user }`, with `expiresIn` in seconds (about 3600). Store them; before `expiresIn` runs out, or when a call returns **18**, call `POST /auth/refresh { refreshToken }` **once**, then retry. If refresh fails, clear the session and go to `/login`. Make sure two parallel 18s don't trigger two refreshes.
- A small adapter that turns a thrown error into the existing `Result` shape (`{ ok: false, error: responseMessage }`), so the drawers keep working (§5).

Request / response examples for login and refresh: `/docs` → **Auth**.

---

## 4. Login & page guarding

### 4.1 Read these first (Next.js docs for *our* version)

This repo runs **Next.js 16.4 with Cache Components**, newer than most tutorials, and `AGENTS.md` asks us to use the docs bundled in `node_modules`. The relevant ones:

| Topic | Local file (exact version) | Online |
|---|---|---|
| **Authentication guide**: login, sessions, authorization | `node_modules/next/dist/docs/01-app/02-guides/authentication.md` | https://nextjs.org/docs/app/guides/authentication |
| ↳ **Optimistic checks with Proxy**: redirect logged-out users | same file, section *"Optimistic checks with Proxy (Optional)"* | https://nextjs.org/docs/app/guides/authentication#optimistic-checks-with-proxy-optional |
| ↳ **Layouts and auth checks**: why a layout check alone isn't enough | same file, section *"Layouts and auth checks"* | https://nextjs.org/docs/app/guides/authentication#layouts-and-auth-checks |
| ↳ **Protecting API routes** | same file, section *"Route Handlers"* | https://nextjs.org/docs/app/guides/authentication#route-handlers |
| **Authentication with Cache Components** (our config) | `node_modules/next/dist/docs/01-app/02-guides/authentication-with-cache-components.md` | https://nextjs.org/docs/app/guides/authentication-with-cache-components |
| **`proxy.ts` file convention** (the new name of `middleware.ts`): `matcher`, cookies, redirects | `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` | https://nextjs.org/docs/app/api-reference/file-conventions/proxy |
| **Proxy getting started** + limitations | `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md` | https://nextjs.org/docs/app/getting-started/proxy |
| **Redirecting** (`redirect`, `router.replace`, `NextResponse.redirect`) | `node_modules/next/dist/docs/01-app/02-guides/redirecting.md` | https://nextjs.org/docs/app/guides/redirecting |
| **`useSearchParams`** (reading `?next=` on the login page) | `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md` | https://nextjs.org/docs/app/api-reference/functions/use-search-params |

### 4.2 What those docs mean for this app

- **`middleware.ts` is now `proxy.ts`** (project root, exports `proxy`). It runs before every matched route and is the place for the "not logged in → `/login`" redirect.
- Proxy should do **optimistic** checks only: read a cookie, never call the database or the API. The docs: it *"should not be your only line of defense"*.
- **Proxy can only read cookies, not `localStorage`.** If the token is kept in `localStorage`, also set a small cookie on login (e.g. `byn_session=1`, no token inside) and remove it on logout, so Proxy has something to check. Alternatively, keep the session in a cookie in the first place (that's the approach in the Next guide).
- **Layouts don't re-render on navigation**, so an auth check that only lives in `app/(app)/layout.tsx` won't re-run on every route change. The real protection sits next to the data, and here that is **the API: every `/api/v1` endpoint already rejects missing or invalid tokens with 18**. The UI just needs to react to 18 (refresh, else `/login`).
- A client-side check in `app/(app)` (call `GET /auth/me` once with the token; on 18 → `/login`) confirms the session with the server and gives you the user's `name` for the sidebar.

### 4.3 Suggested shape

| Layer | Where | Checks | Purpose |
|---|---|---|---|
| 1. Optimistic redirect | `proxy.ts` | session cookie present | Logged-out users go to `/login?next=<path>` before the page renders; logged-in users skip `/login` |
| 2. Session check | client component around `app/(app)` | `GET /auth/me` | Confirms the token with the server; provides the current user |
| 3. Real protection | API (already done) | Bearer token on every request | Data never leaves without a valid token (code 18) |

`proxy.ts` `matcher` should **exclude** `/api/*` (the API answers 401 itself), `/docs` (it has its own Basic auth), `_next/*` and static files. The `proxy.md` reference above has a *Negative matching* section with examples.

### 4.4 Gotchas I checked in this repo

- With **Cache Components**, `usePathname()` / `useSearchParams()` in a client component **outside `<Suspense>`** fails `next build` on dynamic routes like `/pesanan/[id]` ("Next.js encountered URL data … outside of `<Suspense>`"). So:
  - the login page that reads `?next=` should wrap the screen in `<Suspense>`
  - a guard in `app/(app)` should avoid those hooks; read `window.location` inside an effect instead
- **`?next=` redirect:** only accept paths that start with `/` and not `//`, so the login page can't be used to send people to another website.
- **Login uses `username`, not email** (team contract 3.1). The current login screen has an Email field; change the label and the field.
- **Logout:** clear the stored session and the cookie, then go to `/login`. There's no logout endpoint; the token simply expires.

---

## 5. Async forms

`FormDrawer.onSubmit` (`components/app/form-drawer.tsx`) and `PayDrawer.onPay` (`components/screens/payment-dialogs.tsx`) return a `Result` **synchronously** today. With the API they need to accept a `Promise<Result>`, `await` it, and disable the submit button while it's pending, so a double click can't send two orders or two payments. Keep showing `error` from the `Result`; with the adapter from §3 that's the server's `responseMessage`.

---

## 6. Screens and actions

### 6.1 Field mapping: old `lib/types.ts` → API

| Old (localStorage) | API field | Notes |
|---|---|---|
| **Product** `id` | `productId` | |
| `name` | `name` | **Size is part of the name** ("Teh Gelas Melati 180 ml") |
| `size`, `unitsPerDus` | — | **Removed.** Delete them from the form and types |
| `category` | `category` (name) + `categoryId` | List: `GET /categories` |
| `pricePerDus` | `pricePerDusRp` | |
| `minStockDus` | `minStockDus` | |
| `useLookups().stock.get(id)` | `stockDus` | Computed by the server |
| `useLookups().reserved.get(id)` | `reservedDus` | |
| `stock − reserved` | `availableDus` | |
| `stockStatus(stock, min)` | `stockStatus` | Same rule as `lib/domain.ts` |
| **Store** `id` | `storeId` | + `code` (TOKO-001) |
| `phone` | `phone` | **Digits only** (`081200001101`); format for display |
| `useLookups().outstanding.get(id)` | `outstandingRp` | + `openBonCount`, `oldestBonDays` |
| **Order** `id` | `orderId` | |
| `store(storeId).name` | `customerName` | Already joined |
| `deliveryDate` | `scheduledDeliveryDate` | Planned date, may be `null` |
| — | `orderDate` | When ordered (server default: today) |
| `status: confirmed / delivered / cancelled` | `dipesan / dikirim / dibatalkan` | |
| `items[].pricePerDus` | `items[].pricePerDusRp` | + `productName`, `subtotalRp` |
| `orderTotal(o)` / `orderDus(o)` | `totalRp` / `totalDus` | |
| `deliveredAt` | `deliveredDate` (date) / `deliveredAt` (detail only) | |
| **Payment** `paymentFor(orderId)` | on the order: `paymentMethod`, `paymentStatus`, `paidRp`, `remainingRp` | No separate payment object in lists |
| `entries[]` (`amount`, `paidAt` datetime) | `GET /orders/{id}` → `payments[]` (`amountRp`, **`paidDate` date only**) | Use `formatDate`, not `formatDateTime` |
| **Movement** `id` | `movementId` | |
| `type: initial / in / delivery / adjust` | `source` (+ new `out`) | `type` is now just `in` / `out` |
| `qtyDus` signed | `qtyDus` **unsigned** + `type` | signed = `type === "in" ? qtyDus : -qtyDus` |
| `orderId` | `referenceId` | + `customerName` for "Dikirim ke …" |

### 6.2 App shell badges (`components/app/app-shell.tsx` → `useBadges`)

`GET /dashboard/summary` → `lowStockCount` (`/stok`), `bonStoreCount` (`/bon`), `pendingDeliveries` (`/pengiriman`). Refetch it after every mutation; it's cheap.

### 6.3 Home (`components/screens/home-screen.tsx`)

`GET /dashboard/summary` replaces the whole `useMemo`:

| Card | Fields |
|---|---|
| Penjualan 7 hari | `salesLast7DaysRp` vs `salesPrev7DaysRp` |
| Bon belum lunas | `totalBonRp`, `bonStoreCount` toko |
| Total stok | `totalStockDus`, `productCount` produk |
| Stok menipis | `lowStock[]` (products), `lowStockCount` |
| Pengiriman berikutnya | `nextDelivery?.date`, `nextDelivery.orders[]` (`customerName`, `totalDus`), `overdueDeliveries` |
| Grafik mingguan | `weeklySalesRp[]` → `{ label: formatDate(weekStart, { day: "numeric", month: "short" }), total: totalRp, current }` for `SalesChart` |

**Forecast card** → `GET /predictions/stock?horizonDays=7`: use `predictions[]` (`productName`, `predictedDemandDus`, `recommendedRestockDus`, `currentStockDus`, `stockStatus` `aman`/`menipis`/`kritis`). The number is now "kebutuhan 7 hari" instead of "per pengiriman"; update the label. `insufficientHistory[]` = products with under 14 days of sales. On **19**, hide the card or show "Prediksi belum tersedia". Don't block the page on it, since the AI call can take up to 15 s.

**"Pulihkan data demo"** (`resetDemo`) → `POST /dev/seed`. It **wipes all data** and only works outside production; keep the confirm dialog, then refetch.

### 6.4 Stock list (`components/screens/stock-screen.tsx`)

`GET /products?limit=100` (`search=` for the search box, or filter client-side; the catalog is small). Filter *Menipis* / *Habis* by `stockStatus`. The subtitle's total = sum of `stockDus` (or `totalStockDus` from the dashboard).

### 6.5 Product page (`components/screens/product-screen.tsx`, `/stok/[id]`)

- `GET /products/{id}`: `stockDus`, `reservedDus` ("Dipesan"), `availableDus` ("Sisa bebas"), `minStockDus`, `stockStatus` chip, `pricePerDusRp`, `category`. 13 → "Produk tidak ditemukan".
- History: `GET /stock/movements?productId={id}&limit=50` (newest first; paginate). Label: `source === "delivery"` → "Dikirim ke {customerName}", else `MOVEMENT_LABEL[source]` (add `out: "Barang keluar"`). Link `referenceId` → `/pesanan/{referenceId}`.

### 6.6 Product / stock drawers (`components/screens/stock-drawers.tsx`)

| Drawer | Call | Body | Errors |
|---|---|---|---|
| Tambah produk | `POST /products` | `{ name, category, pricePerDusRp, minStockDus, initialStockDus }` | 11, 12, **21** (name exists) |
| Ubah produk | `PATCH /products/{id}` | changed fields of `{ name, category, pricePerDusRp, minStockDus }` | 12, 13, 21 |
| Barang masuk | `POST /stock/in` | `{ productId, qtyDus, note? }` | 12, 13 |
| Hitung ulang | `POST /stock/adjust` | `{ productId, countedDus, note? }`, the **counted** total | **23** |
| **Barang keluar** (new, team contract 3.5) | `POST /stock/out` | `{ productId, qtyDus, note? }` (rusak / hilang) | **14** |

Remove `size` / `unitsPerDus` from `ProductInput`. Category can stay free text (an unknown name creates a category); optionally suggest values from `GET /categories`.

### 6.7 Orders list (`components/screens/orders-screen.tsx`)

- Tab data: `GET /orders?status=dipesan|dikirim|dibatalkan&customerName={query}&page=&limit=20`. The *Belum dikirim* tab adds `sort=scheduledDeliveryDate` (nearest first).
- Tab counts: `GET /orders?status=X&limit=1` per status and read `data.total`.
- Row: `customerName`, `scheduledDeliveryDate`, `totalDus`, `totalRp`, `paymentStatus` chip.

### 6.8 Order page (`components/screens/order-screen.tsx`, `/pesanan/[id]`)

- `GET /orders/{id}`: header `customerName`, subtitle "Kirim {scheduledDeliveryDate}" (may be `null`), chips `status` + `paymentStatus`, `totalRp` / `totalDus`, `items[]` (`productName`, `qtyDus`, `pricePerDusRp`, `subtotalRp`), payments table from `payments[]` (`paidDate`, `amountRp`).
- **Batalkan** (only `status === "dipesan"`) → `POST /orders/{id}/cancel`; 20 = already delivered, 22 = already cancelled. Cancelling also removes its bon.
- **Tandai terkirim** → deliver dialog (§6.10).
- **Catat pembayaran bon** (when `remainingRp > 0` and not cancelled) → `PayDrawer`:
  - amount `=== remainingRp` → `PATCH /orders/{id}/payment` `{ paymentStatus: "lunas" }`
  - otherwise → `POST /orders/{id}/payments` `{ amountRp }`; **24** = more than remaining
  - Then refetch the order and the badges.

### 6.9 New order drawer (`components/app/new-order-drawer.tsx`)

- Products: `GET /products?limit=100`. "Tersedia" = `availableDus`, price `pricePerDusRp`.
- Store combobox: `GET /stores?limit=100` (or `?search=` while typing).
- New store typed in → `POST /stores { name }` (current "Tambah toko" button), **or** just send `customerName` with the order; the server creates the store by name.
- Delivery day picker → `scheduledDeliveryDate`. Don't send `orderDate`; the server uses today (Jakarta).
- **Move the cash / bon picker here** from the deliver dialog (team contract: payment is chosen when ordering). It's required (11 if empty, 15 if invalid).
- Save → `POST /orders`:
  ```json
  { "storeId": "…", "scheduledDeliveryDate": "2026-11-28", "paymentMethod": "bon",
    "items": [{ "productId": "…", "qtyDus": 5 }] }
  ```
  Returns `{ orderId, status, paymentMethod, paymentStatus, totalRp, storeId, customerName }`. Toast, then refetch orders and badges.

### 6.10 Delivery (`components/screens/delivery-screen.tsx` + `DeliverDialog` in `payment-dialogs.tsx`)

- List: `GET /orders?status=dipesan&sort=scheduledDeliveryDate&limit=100`, grouped by `scheduledDeliveryDate` (`null` → "Tanpa tanggal").
- "Muatan" table (need vs stock): sum `items[].qtyDus` per product, compare with `stockDus` from `GET /products?limit=100`.
- **DeliverDialog: remove the payment-method picker** (chosen at order time; show `paymentMethod` as text). Optionally `GET /orders/{id}/shortages` when it opens (empty `items` = OK). Confirm → `POST /orders/{id}/deliver` with `{}` (date defaults to today).
  - **14**: something is short, **nothing changed**; the message lists the products. Keep the dialog open.
  - 20 / 22: already delivered / cancelled → close and refetch.
  - Success returns `stockAfter[]`. Toast, then refetch the list, products and badges.

### 6.11 Bon list (`components/screens/bon-screen.tsx`)

`GET /receivables/by-store?search={query}&limit=100` → `totalBonRp` (header card), `total` ("N toko belum lunas"), rows `{ storeId, customerName, area, outstandingRp, openBonCount, oldestBonDays }`. These are the old `BonRow` fields with new names.

### 6.12 Store page (`components/screens/store-screen.tsx`, `/toko/[id]`)

- `GET /stores/{id}`: `name`, `area`, `phone` (digits; format for display, keep `tel:` as digits), `outstandingRp` ("Sisa bon").
- History: `GET /orders?storeId={id}`. Unpaid only: `GET /receivables?storeId={id}`.
- **Terima bayaran** → `POST /stores/{id}/payments { amountRp }`. The server splits it across the store's bons, oldest first. 24 = more than the total, 16 = nothing owed.
- **Pesanan baru** → open the new-order drawer with `storeId`.

### 6.13 Assistant (`components/screens/assistant-screen.tsx`)

- Replace `demoAnswer()` with `POST /chat { question, sessionId? }` → `{ sessionId, answer, intent, answerType, createdAt }`. Keep `sessionId` and send it with follow-ups. Store names in `answer` are already real (the backend swaps the anonymous codes back).
- Restore a conversation: `GET /chat/history?sessionId=…`.
- Keep the "thinking" indicator; the AI can take up to 30 s.
- **19** (503 down / 429 quota): show `responseMessage` as the assistant's reply.
- Remove the "Demo" chip.

### 6.14 Keeping screens fresh

There's no realtime; after each mutation, refetch what it affects:

| Action | Refetch |
|---|---|
| product add/edit, stock in/out/adjust | products, that product + movements, dashboard |
| new order / cancel | orders, dashboard, products (reserved stock) |
| deliver | orders, products, dashboard |
| any payment | that order or store, bon list, dashboard |

A `refresh()` per screen is enough. If it gets messy, [TanStack Query](https://tanstack.com/query) (`invalidateQueries`) fits well; we already use TanStack Table.

---

## 7. Behaviour changes vs the demo (tell the owner)

1. Login uses a **username** (`owner`), not an email.
2. **Cash / bon is chosen when the order is recorded**, not at delivery. A cash order is lunas right away.
3. A **bon order is bon from the moment it's recorded**, so it shows in the bon list before delivery (`/receivables` has a `status` field to mark "belum dikirim").
4. Cancelling an order removes its bon. Cash refunds aren't tracked in the app.
5. Products have **no size / units-per-dus fields**; the size is in the name.
6. Phone numbers are stored as **digits only**.
7. Payments record a **date**, not a time.
8. New: **Barang keluar** (damaged / lost stock).
9. Deliveries are **all or nothing**: one short item rejects the whole delivery. Stock never goes below 0.
10. [v1.4] **Undoing a delivery keeps the bill** (it belongs to the order, see 2). Only the stock comes back. Reopening a cancelled order brings its bon back.

---

## 8. Test checklist before merging a screen

- [ ] Logged out → `/stok` redirects to `/login?next=/stok`, and after login comes back to `/stok`
- [ ] Logged in → `/login` redirects to `/`
- [ ] Wrong password shows "Username atau password salah."
- [ ] Leave the tab over an hour → the next action still works (token refresh), no logout
- [ ] Clear the stored session → the next request goes to `/login`
- [ ] `next build` passes (Cache Components is strict about URL hooks, §4.4)
- [ ] Forms show the server's message for 11 / 12 / 21 / 23 / 24 and keep the drawer open
- [ ] Deliver with too little stock → 14 message, stock unchanged
- [ ] Badges and lists update after each action without a reload
- [ ] Lists with more than 20 rows page correctly (`page`, `total`)
- [ ] Dark mode + mobile still fine (BoardUI tokens only, see `AGENTS.md`)

Questions about the API → ask me (Zaky). Field-level details are in `/docs` and [`API_CONTRACT.md`](./API_CONTRACT.md).

---

## 9. v1.4: archive, delete, order edits

Added 2026-12-01 (PR #5). The UI for these already exists from PR #4 and runs on demo data; this section maps each button to its endpoint. Full rules: [`API_CONTRACT.md`](./API_CONTRACT.md) §4.1, examples in `/docs`.

### 9.1 What replaces what

| Screen · button | Demo call | API call | Errors to handle |
|---|---|---|---|
| Product page · **Arsipkan / Aktifkan kembali** | `setProductArchived(id, v)` | `PATCH /products/{id}` `{ archived: v }` → updated product | 13 |
| Product page · **Hapus** | `deleteProduct(id)` | `DELETE /products/{id}` → `{ productId }` | **25**, 13 |
| Store page · **Arsipkan / Aktifkan kembali** | `setStoreArchived(id, v)` | `PATCH /stores/{id}` `{ archived: v }` → updated store | 13 |
| Store page · **Hapus** | `deleteStore(id)` | `DELETE /stores/{id}` → `{ storeId }` | **25**, 13 |
| Order page · **Ubah pesanan** (`edit-order-drawer.tsx`) | `updateOrder(id, { deliveryDate, items })` | `PATCH /orders/{id}` `{ scheduledDeliveryDate, items }` → order as in `GET /orders/{id}` | 11, 12, 13, 20, 22, **24** |
| Order page · **Kembali ke belum dikirim** | `revertDelivery(id)` | `POST /orders/{id}/revert-delivery` → `{ orderId, status: "dipesan", stockAfter[] }` | 20, 22 |
| Order page · **Buka kembali pesanan** | `reopenOrder(id)` | `POST /orders/{id}/reopen` → `{ orderId, status: "dipesan" }` | 20, 22 |

Every product and store in API responses now has `archived: boolean`.

### 9.2 Lists and pickers

`GET /products` and `GET /stores` take `archived`:

| Query | Returns | Use for |
|---|---|---|
| *(omitted)* | everything | Stock list (`stock-screen.tsx`) and pelanggan list (`customers-screen.tsx`): they show active + *Arsip (n)* together, so fetch once and split client-side like today |
| `archived=false` | active only | New-order drawer product and store pickers |
| `archived=true` | archived only | If you'd rather load the *Arsip* tab lazily |

Edit-order drawer: keep showing lines already on the order even if that product is archived since, but only offer **active** products for new lines (today it lists all products).

### 9.3 Things the demo did differently

1. **Showing the Hapus button.** The demo hides it with `inOrders` / `canDelete`, computed from local state. The API has no "has history" field:
   - Product: show **Hapus** always and handle **25** with a toast (`responseMessage` already says "Arsipkan saja"). There's no orders-by-product filter to check beforehand.
   - Store: either do the same, or keep `canDelete` with `GET /orders?storeId={id}&limit=1` → `data.total === 0`.
   - After a successful delete, `router.push("/stok")` / `router.push("/pelanggan")` as today.
2. **Revert dialog copy** in `order-screen.tsx` says "catatan pembayarannya dihapus". That's no longer true: the bill and any payments stay. Suggested: *"Stok {n} dus kembali ke gudang. Pesanan bisa diubah atau dikirim ulang."*
3. **Edit order field names:** `deliveryDate` → `scheduledDeliveryDate` (`YYYY-MM-DD`, ≥ `orderDate`, or `null` to clear). `items` replaces the whole list: send every line, not just the changed ones.
4. **Edit order prices:** same rule as the drawer's preview. Existing lines keep their price, new lines use the current one. Use the returned `totalRp` after saving.
5. **Edit order and the bill:** a cash order stays lunas at the new total. For a bon order that's already partly paid, the new total can't be below `paidRp`; the API returns **24**. Show it inline in the drawer and keep it open.
6. **Stock history after a revert:** the product page's movements show the delivery *and* its reversal, as `source: "delivery"`, `type: "in"`, `note: "Pengiriman dibatalkan"`, with the same `referenceId`. Suggested label: *"Pengiriman dibatalkan ({customerName})"* when `source === "delivery" && type === "in"`.

### 9.4 Refetch after each action

| Action | Refetch |
|---|---|
| archive / unarchive product | that product, products list, dashboard |
| delete product | products list (then navigate away) |
| archive / unarchive / delete store | that store, stores list |
| edit order | that order, orders list, products (reserved stock), bon list if it's a bon |
| revert delivery | that order, orders list, products (stock + reserved), dashboard |
| reopen order | that order, orders list, products (reserved), bon list, dashboard |

### 9.5 Checklist

- [ ] Archive a product → gone from the stock list and order pickers, visible under *Arsip*, stock unchanged; unarchive brings it back
- [ ] Delete a product that was never ordered → removed, redirected to `/stok`
- [ ] Delete a product that was ordered → 25 toast, nothing removed
- [ ] Same three for a store (`/pelanggan`)
- [ ] Edit a pending order (date + add a line) → old line keeps its price, total updates, list and detail match
- [ ] Edit a part-paid bon below what's paid → 24 inline, drawer stays open
- [ ] Revert a delivered order → stock comes back, order is *Belum dikirim*, bill unchanged, history shows the reversal
- [ ] Reopen a cancelled order → *Belum dikirim*, bon is back in the bon list and payable

