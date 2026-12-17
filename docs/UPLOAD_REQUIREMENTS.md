# Upload (Unggah) requirements

Bulk import of products/stock, customers and orders from a file. Based on [PR #18](https://github.com/Capstone-HarmoniX/stock-fs-app/pull/18) (`feat/unggah`, commit `c1a7427`), reviewed 17 Dec 2026.

Decided 17 Dec 2026: only the owner can import, only new orders are imported, and uploaded files are stored in Cloudflare R2: same account as the E2E proof, different bucket. The PR has neither.

Update 17 Dec 2026: every gap below is fixed in PR #19, merged into `main` together with PR #18. Still to check: uploads to the real R2 bucket, which need its API key, and checks 6 and 9 on the deployed app. The Status columns describe PR #18 as reviewed.

Status: **Done** = in the PR and covered by its tests or checked by hand against a local database. **Built** = in the PR, read but not tested. **Gap** = missing or wrong in the PR.

## 1. Goal

The owner can move existing records (Excel or CSV) into the app without typing each one, sees every problem before anything is saved, and never ends up with wrong stock or half an order.

## 2. Scope

| Screen | Entity | Creates |
|---|---|---|
| Stok | `products` | new products with opening stock, or extra stock for products that exist |
| Pelanggan | `stores` | new customers (toko / agen) |
| Pesanan | `orders` | new orders with status `dipesan` |

Out of scope: editing or deleting through a file, importing payments on a bon, importing past (already delivered) orders, PDF or photo import, a screen for browsing old uploads.

## 3. User flow

1. The owner sees an **Unggah** button; staff do not. It opens a drawer with the template download (`.xlsx`, `.csv`) and the column rules.
2. The owner picks a file. The browser sends it to R2, then the server reads it from there and checks it. No products, customers or orders are saved yet.
3. The preview shows the number of Valid, Peringatan and Di-drop rows, and the reason for each problem row.
4. **Cek Data Dulu** closes without saving. **Bersihkan & Simpan** saves only the clean rows.
5. A toast reports what was saved, and the list behind the drawer refreshes.

## 4. File rules

| ID | Requirement | Status |
|---|---|---|
| F1 | Accept `.csv` (comma or semicolon, UTF-8) and `.xlsx` (first sheet) | Done |
| F2 | Reject empty files, header-only files and other extensions with a clear message | Built |
| F3 | At most 2,000 data rows | Built |
| F4 | At most 5 MB, checked when the upload is requested and again on the stored file. The file goes straight to R2, because Vercel Functions reject request bodies over 4.5 MB | **Gap**: sent through Vercel |
| F5 | Accept common header names (`produk`, `harga`, `no_hp`, …) as well as the template's | Built |
| F6 | Row numbers in the preview match the file. In a CSV, every blank line shifts the numbers after it by one | **Gap** |

### Columns

| Entity | Required | Optional |
|---|---|---|
| `products` | `nama_produk` (≤ 100), `kategori` (≤ 50), `harga_per_dus` (> 0) | `stok_awal` (≥ 0), `stok_minimum` (≥ 0) |
| `stores` | `nama_pelanggan` (≤ 100) | `jenis` (toko / agen, default toko), `area` (≤ 100), `telepon` (8–15 digits), `catatan` (≤ 500) |
| `orders` | `nama_pelanggan`, `nama_produk`, `jumlah_dus` (> 0), `metode_bayar` (cash / bon) | `kode_pesanan`, `tanggal_pesan` (default today), `tanggal_kirim` (≥ `tanggal_pesan`) |

Numbers are whole; `30.000` and `Rp 30.000` mean 30000. Dates are `YYYY-MM-DD` or `DD/MM/YYYY`.

## 5. Business rules

| ID | Requirement | Status |
|---|---|---|
| B1 | Names match existing records ignoring case and outer spaces | Built |
| B2 | A product that exists gets `stok_awal` added as a stock-in movement ("Impor stok"), shown as a warning first | Done |
| B3 | When an existing product's price, category or minimum differs from the file, the warning says the file's values are ignored | **Gap**: ignored silently |
| B4 | Archived products are dropped, as they already are in the orders import | **Gap**: stock is added to the archived product |
| B5 | A customer that already exists, or appears twice in the file, is dropped | Done |
| B6 | Rows with the same `kode_pesanan` become one order and must share customer, payment method, order date and delivery date | **Gap**: delivery date is not compared |
| B7 | If any row of a `kode_pesanan` is invalid, the whole order is dropped | **Gap**: the order is saved without that item |
| B8 | Order items must be existing, active products. Prices come from the product, not the file | Done |
| B9 | Bon only for agen. An unknown customer is created as a toko, with a warning | Done |
| B10 | Numbers too large for the database are dropped in the preview | **Gap**: a price of 3.000.000.000 shows as valid, then saving fails with code 99 |
| B11 | Only new orders. Every imported order starts as `dipesan`, and there is no way to import one as delivered | Done |
| B12 | A row with `tanggal_kirim` before today is dropped as an old order. The template's example dates must be in the future | **Gap**: past dates are accepted, and the template uses May 2026 |

## 6. Access and storage

| ID | Requirement | Status |
|---|---|---|
| P1 | Every import endpoint returns code 26 (HTTP 403) unless the user is the owner, checked on the server | **Gap**: any logged-in user |
| P2 | The **Unggah** button is hidden for staff on Stok, Pelanggan and Pesanan | **Gap** |
| R1 | The file is stored in its own private bucket, `stock-fs-imports`, in the same Cloudflare account as the E2E proof bucket (`stock-fs-e2e`). The API key can only reach the imports bucket | **Gap** |
| R2 | The browser uploads with a presigned PUT link that works for one key and expires after 5 minutes | **Gap** |
| R3 | The key is `imports/{entity}/{importId}.{ext}`. The original file name is kept in the database, not in the key | **Gap** |
| R4 | R2 keys stay on the server: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_IMPORT_BUCKET` | **Gap** |
| R5 | Bucket CORS allows `PUT` only from the app's own addresses | **Gap** |
| R6 | An `imports` table records the ID, entity, file name, file hash, status (`uploaded`, `previewed`, `committed`), who imported it, when, and the result counts | **Gap**: needs a migration |
| R7 | If R2 cannot be reached, the drawer says so and nothing is saved | **Gap** |
| R8 | Files are deleted 90 days after upload by an R2 lifecycle rule. The `imports` record stays | **Gap** |

## 7. Saving

| ID | Requirement | Status |
|---|---|---|
| C1 | On save the server reads the file from R2 and validates it again. The browser sends only the import ID, never rows | **Gap**: rows are validated again, but come from the browser |
| C2 | One transaction: everything is saved or nothing is | Built |
| C3 | An import can be saved once. Its status changes to `committed` in the same transaction as the data, and a repeat is rejected | **Gap**: saving twice added the stock twice |
| C4 | Warn when a file with the same hash was already imported | **Gap** |
| C5 | 2,000 rows save in under 30 s. Insert in batches: the PR sends at least one query per row, and the pooler can take about 0.5 s per round trip | **Gap**: not measured |
| C6 | A name taken between preview and save returns code 21 with a message, not 99 | **Gap** |

## 8. API

All need an owner's Bearer token and use the standard envelope, except the template, which returns the file.

| Endpoint | Request | Returns |
|---|---|---|
| `GET /import/{entity}/template` | `format=xlsx\|csv` | file |
| `POST /import/{entity}/uploads` (new) | `{ fileName, sizeBytes }` | `importId`, `uploadUrl`, `expiresAt` |
| `POST /import/{entity}/preview` | `{ importId }` (was multipart `file`) | counts, `rows[]` |
| `POST /import/{entity}/commit` | `{ importId }` (was `{ rows }`) | `insertedCount`, `stockAddedCount`, `totalAddedDus`, `skippedCount`, `message` |

| ID | Requirement | Status |
|---|---|---|
| A1 | Codes: 11 empty, 12 wrong format, 13 unknown entity or import, 18 token, 26 not the owner | **Gap**: 26 is missing |
| A2 | An expired token is refreshed during preview and download, as in the rest of the app. Both use plain `fetch` and skip the refresh | **Gap** |
| A3 | The endpoints are in `/docs` (OpenAPI) and in `API_CONTRACT.md` | **Gap**: OpenAPI only |

## 9. Interface

- Bahasa Indonesia, BoardUI components and semantic tokens, light and dark.
- Drawer from the side on desktop, from the bottom on a phone.
- Buttons are disabled while a file is checked or saved, and the drawer cannot be closed then.
- Errors stay visible in the drawer, with the file still loaded where possible.

## 10. Acceptance checks

1. Upload each template unchanged. Products and customers show 0 Di-drop; orders show Di-drop until the example products exist.
2. A file with a blank name, a negative price and a negative stock drops those three rows with one reason each.
3. An order of three items with one unknown product is dropped whole (B7).
4. Two save requests for the same preview add stock once (C3).
5. An archived product in the file is dropped and its stock does not change (B4).
6. 2,000 product rows save in under 30 s on the deployed app (C5).
7. An import started with an expired token works without logging in again (A2).
8. A staff account sees no **Unggah** button, and calling each endpoint directly returns code 26 (P1, P2).
9. A 5 MB file uploads on the deployed app, and its R2 link does not open without signing (F4, R1).

Before merging: P1, P2, B4, B7, B10, C3, F4 and the R2 storage (R1–R8).
