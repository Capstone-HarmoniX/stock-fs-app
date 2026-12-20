# BYN Stock

Aplikasi web untuk mengelola stok, pesanan, pengiriman, dan bon (piutang) di **BYN Jaya Perkasa Grosir**. Dilengkapi dashboard penjualan, prediksi stok, dan asisten AI yang bisa ditanya soal data toko.

Proyek capstone tim HarmoniX (A26-CS018). Repo ini berisi **frontend dan backend** dalam satu aplikasi Next.js. Layanan AI-nya ada di repo terpisah:

| Repo | Isi |
|---|---|
| `stock-fs-app` (repo ini) | Aplikasi web, API, dan database |
| [`byn-ai-service`](https://github.com/Capstone-HarmoniX/byn-ai-service) | Prediksi stok dan chatbot (Python, FastAPI) |

## Daftar isi

- [Akun uji untuk tim Asah](#akun-uji-untuk-tim-asah)
- [Fitur](#fitur)
- [Teknologi](#teknologi)
- [Arsitektur](#arsitektur)
- [Menjalankan di komputer sendiri](#menjalankan-di-komputer-sendiri)
- [Environment variable](#environment-variable)
- [Perintah](#perintah)
- [Struktur folder](#struktur-folder)
- [Aturan bisnis](#aturan-bisnis)
- [API](#api)
- [Database](#database)
- [Test](#test)
- [Panduan pengembangan](#panduan-pengembangan)
- [Deploy](#deploy)
- [Masalah umum](#masalah-umum)
- [Dokumentasi lain](#dokumentasi-lain)

## Akun uji untuk tim Asah

Aplikasi bisa langsung dicoba di <https://www.byncorp.web.id> tanpa instalasi. Login dengan akun berikut:

| Username | Password | Peran |
|---|---|---|
| `owner` | `localbynpwd` | owner (akses ke semua fitur) |

## Fitur

| Menu | Halaman | Kegunaan |
|---|---|---|
| Beranda | `/` | Ringkasan stok, permintaan, transaksi, dan pembayaran |
| Stok | `/stok`, `/stok/[id]` | Produk, barang masuk / keluar, koreksi hasil hitung, riwayat stok |
| Pesanan | `/pesanan`, `/pesanan/[id]` | Catat, ubah, batalkan, dan buka kembali pesanan |
| Pelanggan | `/pelanggan`, `/toko/[id]` | Data toko / agen beserta pesanan dan bonnya |
| Pengiriman | `/pengiriman` | Pesanan yang perlu dikirim |
| Bon | `/bon` | Tagihan yang belum lunas dan pencatatan pembayaran |
| Asisten | `/asisten` | Tanya jawab dengan AI tentang stok, penjualan, dan pembayaran |

Ada juga **Unggah** di halaman Stok, Pelanggan, dan Pesanan: impor data massal dari `.xlsx` atau `.csv`, dengan pratinjau sebelum disimpan.

Ada dua peran: **owner** dan **staff**. Hanya owner yang bisa mengunggah data dan membatalkan pembayaran yang sudah tercatat. Fitur lain bisa dipakai keduanya.

## Teknologi

| Bagian | Teknologi |
|---|---|
| Framework | Next.js 16 (App Router, Cache Components), React 19, TypeScript |
| Tampilan | Tailwind CSS v4, BoardUI, React Aria, Recharts, Motion |
| Database | PostgreSQL (Supabase), Drizzle ORM |
| Login | JWT buatan sendiri (`jose`), password di-hash dengan scrypt |
| File unggahan | Cloudflare R2 (bucket privat) |
| AI | [`byn-ai-service`](https://github.com/Capstone-HarmoniX/byn-ai-service) (FastAPI) |
| Dokumentasi API | OpenAPI + Scalar di `/docs` |
| Log | Pino |
| Test | Node test runner, Playwright |

Supabase hanya dipakai sebagai hosting Postgres. Aplikasi ini **tidak** memakai Supabase Auth.

## Arsitektur

![Browser memanggil Next.js dan mengunggah file ke Cloudflare R2. Next.js mengakses PostgreSQL, membaca file dari R2, dan memanggil layanan AI di VPS](docs/architecture.png)

Komponen, alur penting, keputusan desain, dan risikonya ada di [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

Alur satu request:

1. Layar memanggil API lewat fungsi di `lib/api/`.
2. `authed()` memeriksa token, lalu route handler memvalidasi input.
3. Service menjalankan aturan bisnis. Penulisan data berjalan dalam transaksi database.
4. Hasil dikembalikan dalam format respons yang sama untuk semua endpoint.

**Pengamanan halaman.** `proxy.ts` mengarahkan pengguna yang belum login ke `/login` berdasarkan cookie `byn_session`. Cookie itu hanya penanda dan tidak berisi token. Pengamanan sebenarnya ada di API, yang memeriksa token di setiap request.

## Menjalankan di komputer sendiri

Bagian ini adalah versi ringkas. Untuk panduan lengkap dengan hasil yang diharapkan di tiap langkah, cara menjalankan layanan AI, dan solusi masalah, buka [`docs/RUNBOOK.md`](docs/RUNBOOK.md).

### Yang dibutuhkan

- Node.js 22 atau lebih baru, beserta npm
- PostgreSQL: lewat Docker (langkah di bawah) atau proyek Supabase

### 1. Ambil kode dan pasang dependensi

```bash
git clone git@github.com:Capstone-HarmoniX/stock-fs-app.git
cd stock-fs-app
npm ci
```

### 2. Siapkan database

**Pilihan A: Docker lokal**

```bash
docker run -d --name byn-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=byn -p 54329:5432 postgres:17-alpine
```

Setelah Postgres siap (beberapa detik), buat role yang dibutuhkan migrasi. Langkah ini hanya untuk Postgres lokal, jangan dijalankan di Supabase.

```bash
# macOS, Linux, Git Bash
docker exec -i byn-pg psql -U postgres -d byn < scripts/local-supabase-stub.sql
```

```powershell
# PowerShell
Get-Content scripts/local-supabase-stub.sql | docker exec -i byn-pg psql -U postgres -d byn
```

**Pilihan B: Supabase**

Buat proyek Supabase, lalu salin dua connection string: *transaction pooler* (port 6543) untuk aplikasi dan *session pooler* atau koneksi langsung (port 5432) untuk migrasi.

### 3. Buat `.env.local`

Salin `.env.example` menjadi `.env.local`, lalu isi minimal nilai berikut. Contoh untuk Docker lokal:

```dotenv
AUTH_JWT_SECRET=ganti-dengan-teks-acak-minimal-32-karakter
DATABASE_URL=postgresql://postgres:postgres@localhost:54329/byn
DATABASE_URL_DIRECT=postgresql://postgres:postgres@localhost:54329/byn
SEED_OWNER_USERNAME=owner
SEED_OWNER_PASSWORD=password-minimal-8-karakter
```

### 4. Buat tabel dan data contoh

```bash
npm run db:migrate
npm run db:seed
```

> [!WARNING]
> `db:seed` **menghapus data bisnis** di database yang ditunjuk `DATABASE_URL`, lalu mengisinya dengan data contoh. Jangan jalankan ke database produksi. Penolakannya hanya aktif jika `NODE_ENV=production`, jadi selalu periksa `DATABASE_URL` dulu.

### 5. Jalankan

```bash
npm run dev
```

Buka <http://localhost:3000>, lalu login dengan `SEED_OWNER_USERNAME` dan `SEED_OWNER_PASSWORD`.

Tanpa layanan AI, prediksi dan asisten tidak tersedia. Tanpa R2, fitur Unggah tidak bisa dipakai. Bagian lain tetap berjalan. Cara menyalakan layanan AI ada di [`docs/AI_INTEGRATION.md`](docs/AI_INTEGRATION.md#menjalankan-bersama-di-komputer-sendiri).

### Menambah pengguna

```bash
npm run user:create -- kasir password-kasir "Nama Kasir" staff
```

Urutannya: username, password, nama, peran. Jika peran tidak diisi, pengguna menjadi **owner**. Jika username sudah ada, perintah ini hanya mengganti password-nya.

## Environment variable

Simpan di `.env.local`, yang tidak ikut ter-commit. Jangan memberi awalan `NEXT_PUBLIC_`, karena semuanya khusus server.

| Variable | Wajib? | Kegunaan |
|---|---|---|
| `AUTH_JWT_SECRET` | Ya | Menandatangani token login, minimal 32 karakter. Buat dengan `openssl rand -base64 48` |
| `DATABASE_URL` | Ya | Koneksi aplikasi. Di Supabase pakai port 6543 |
| `DATABASE_URL_DIRECT` | Disarankan | Koneksi migrasi. Di Supabase pakai port 5432. Jika kosong, hapus barisnya agar `DATABASE_URL` yang dipakai |
| `DATABASE_POOL_MAX` | Tidak | Batas koneksi utama, bawaan `5`. Transaksi memakai pool terpisah sebesar setengahnya |
| `AI_SERVICE_URL` | Untuk AI | Alamat layanan FastAPI |
| `AI_SERVICE_API_KEY` | Untuk AI | Dikirim sebagai header `X-API-Key` |
| `R2_ACCOUNT_ID` | Untuk Unggah | ID akun Cloudflare |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Untuk Unggah | Token R2 dengan izin baca dan tulis, khusus untuk bucket ini |
| `R2_IMPORT_BUCKET` | Untuk Unggah | Nama bucket privat, misalnya `stock-fs-imports` |
| `R2_ENDPOINT` | Tidak | Mengganti endpoint R2 bawaan |
| `SEED_OWNER_USERNAME`, `SEED_OWNER_PASSWORD` | Untuk seed | Akun owner yang dibuat `db:seed` |
| `DOCS_USERNAME`, `DOCS_PASSWORD` | Untuk `/docs` | Login halaman dokumentasi API. Jika salah satu kosong, `/docs` menjawab 404 |
| `LOG_LEVEL` | Tidak | Bawaan `debug` saat development, `info` di produksi |
| `LOG_PRETTY` | Tidak | `false` menampilkan log JSON saat development |

## Perintah

| Perintah | Kegunaan |
|---|---|
| `npm run dev` | Server development |
| `npm run build` | Build produksi |
| `npm start` | Menjalankan hasil build |
| `npm run lint` | ESLint |
| `npm test` | Test API (sama dengan `npm run test:api`) |
| `npm run e2e:build` | Build khusus untuk test Playwright |
| `npm run test:e2e` | Test Playwright |
| `npm run db:generate` | Membuat migrasi dari perubahan `lib/db/schema.ts` |
| `npm run db:migrate` | Menerapkan migrasi |
| `npm run db:seed` | **Menghapus data bisnis**, lalu mengisi data contoh |
| `npm run db:studio` | Melihat isi database dengan Drizzle Studio |
| `npm run user:create` | Membuat pengguna atau mengganti password |

## Struktur folder

```text
app/
  (app)/              halaman setelah login
  login/              halaman login
  api/v1/             endpoint REST
  docs/               dokumentasi API interaktif
components/
  screens/            isi tiap halaman
  app/                shell, drawer formulir, dan komponen khusus aplikasi
  base/ application/ foundations/   komponen BoardUI
lib/
  api/                pemanggil API dan sesi login di browser
  db/                 koneksi dan skema Drizzle
  server/             autentikasi, respons, validasi, OpenAPI, R2, log
  server/services/    aturan bisnis dan query
drizzle/              migrasi SQL
scripts/              seed dan pembuatan pengguna
tests/api/            test API
e2e/                  test Playwright
docs/                 kontrak API, skema, dan catatan teknis
proxy.ts              pengalihan ke halaman login
```

## Aturan bisnis

**Stok**

- Stok tidak disimpan sebagai satu angka, melainkan dihitung dari seluruh catatan di `stock_movements`.
- Stok berkurang saat pesanan **dikirim**, bukan saat dicatat.
- Pengiriman bersifat semua atau tidak sama sekali. Jika stok satu barang kurang, seluruh pengiriman ditolak.
- Mengurungkan pengiriman menambahkan catatan baru. Riwayat lama tetap ada.

**Pesanan**

```mermaid
stateDiagram-v2
  [*] --> dipesan
  dipesan --> dikirim: kirim
  dikirim --> dipesan: urungkan pengiriman
  dipesan --> dibatalkan: batalkan
  dibatalkan --> dipesan: buka kembali
```

Harga per dus dikunci saat pesanan dicatat, jadi perubahan harga produk tidak mengubah pesanan lama.

**Pembayaran**

- Metode bayar (`cash` atau `bon`) dipilih saat pesanan dicatat.
- Pelanggan berjenis `toko` harus bayar lunas. Hanya `agen` yang boleh bon.
- Bon bisa dicicil, tetapi pembayaran tidak boleh melebihi sisanya.

**Data**

- Produk dan pelanggan yang sudah punya riwayat tidak bisa dihapus, hanya diarsipkan.
- Perubahan kategori, produk, dan pelanggan dicatat di `audit_log`.
- Uang dan jumlah dus selalu bilangan bulat. Tanggal bisnis memakai zona waktu Asia/Jakarta.
- Layanan AI menerima kode seperti `TOKO-001` sebagai pengganti nama pelanggan. Backend mengembalikannya ke nama asli.

## API

Semua endpoint berada di bawah `/api/v1`. Selain login dan refresh, semuanya membutuhkan header `Authorization: Bearer <token>`.

```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"owner","password":"password-kamu"}'
```

Format respons selalu sama. `responseCode` bernilai `"00"` jika berhasil, dan `data` bernilai `null` jika gagal.

```json
{ "responseMessage": "Data berhasil diambil.", "responseCode": "00", "data": {} }
```

Access token berlaku 1 jam dan refresh token 30 hari.

| Kelompok | Endpoint | Method |
|---|---|---|
| Login | `/auth/login`, `/auth/refresh` | POST |
| | `/auth/me` | GET |
| Kategori | `/categories` | GET, POST |
| | `/categories/{id}` | PATCH |
| Produk | `/products` | GET, POST |
| | `/products/{id}` | GET, PATCH, DELETE |
| Stok | `/stock/in`, `/stock/out`, `/stock/adjust` | POST |
| | `/stock/movements` | GET |
| Pelanggan | `/stores` | GET, POST |
| | `/stores/{id}` | GET, PATCH, DELETE |
| | `/stores/{id}/payments` | POST |
| Pesanan | `/orders` | GET, POST |
| | `/orders/{id}` | GET, PATCH |
| | `/orders/{id}/deliver`, `/revert-delivery`, `/cancel`, `/reopen` | POST |
| | `/orders/{id}/shortages` | GET |
| Pembayaran | `/orders/{id}/payment` | PATCH |
| | `/orders/{id}/payments`, `/payments/reverse` | POST |
| Bon | `/receivables`, `/receivables/by-store` | GET |
| Dashboard | `/dashboard/summary`, `/dashboard/stock/*`, `/dashboard/finance/*` | GET |
| AI | `/predictions/stock`, `/chat/history` | GET |
| | `/chat` | POST |
| Impor | `/import/{entity}/template` | GET |
| | `/import/{entity}/uploads`, `/preview`, `/commit` | POST |
| Lainnya | `/audit-log` | GET |
| | `/dev/seed` (menghapus data bisnis, nonaktif di produksi) | POST |

`{entity}` adalah `products`, `stores`, atau `orders`.

Untuk parameter lengkap dan mencoba endpoint langsung, isi `DOCS_USERNAME` dan `DOCS_PASSWORD`, lalu buka <http://localhost:3000/docs>. Spesifikasi mentahnya ada di `/docs/openapi.json`. Daftar kode respons ada di [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md#2-response-codes).

## Database

```mermaid
erDiagram
  categories ||--o{ products : "mengelompokkan"
  products ||--o{ stock_movements : "riwayat stok"
  products ||--o{ order_items : "dipesan"
  stores ||--o{ orders : "memesan"
  orders ||--|{ order_items : "berisi"
  orders ||--|| payments : "ditagih"
  orders ||--o{ stock_movements : "pengiriman"
  payments ||--o{ payment_entries : "dibayar"
  profiles ||--o{ chat_sessions : "memiliki"
  chat_sessions ||--o{ chat_messages : "berisi"
  profiles ||--o{ audit_log : "mengubah"
  profiles ||--o{ imports : "mengunggah"
```

Tiga view dipakai untuk perhitungan: `product_stock`, `payment_balances`, dan `daily_sales`.

Untuk mengubah skema:

1. Ubah `lib/db/schema.ts`.
2. Jalankan `npm run db:generate`, lalu periksa SQL baru di `drizzle/`.
3. Jalankan `npm run db:migrate`.
4. Commit skema beserta seluruh file migrasinya.

Trigger, view, dan RLS ditulis langsung dalam SQL migrasi, jadi perubahannya tidak dibuat otomatis oleh `db:generate`. Jangan mengubah migrasi yang sudah diterapkan di database bersama.

## Test

**Test API** memakai Postgres sungguhan dan membuat ulang database `byn_test`. Dengan container `byn-pg` dari langkah di atas, cukup jalankan:

```bash
npm test
```

Tanpa Docker, jalankan `npx tsx e2e/pg-server.ts` di terminal lain sebagai gantinya. Untuk memakai server lain, isi `TEST_DATABASE_URL`. Database yang ditunjuk akan **dihapus dan dibuat ulang**.

**Test Playwright** menyiapkan database sementaranya sendiri:

```bash
npx playwright install chromium   # sekali saja
npm run e2e:build
npm run test:e2e
```

Di Windows, `npm run e2e:build` gagal karena cara penulisan variable-nya. Gantinya di PowerShell:

```powershell
$env:NEXT_DIST_DIR = ".next-e2e"; npx next build; Remove-Item Env:NEXT_DIST_DIR
```

## Panduan pengembangan

**Menambah endpoint**

1. Tulis query dan aturannya di `lib/server/services/`. Gunakan `withUser()` untuk menulis data agar pelakunya tercatat.
2. Buat `app/api/v1/<path>/route.ts` dengan pembungkus `authed()`.
3. Untuk kesalahan bisnis, lempar `ApiError` dengan kode yang sesuai.
4. Perbarui `lib/server/openapi.ts`. Test akan gagal jika isinya berbeda dengan route yang ada.
5. Tambahkan test di `tests/api/` dan perbarui `docs/API_CONTRACT.md`.

**Mengubah tampilan**

- Pakai komponen BoardUI yang sudah ada sebelum membuat yang baru.
- Pakai token warna semantik seperti `text-text-primary`, bukan `text-gray-500`, agar mode gelap ikut bekerja.
- Gabungkan class dengan `cx()` dan ambil ikon dari `@remixicon/react`.

Aturan lengkapnya ada di [`AGENTS.md`](AGENTS.md). Next.js versi ini berbeda dari versi lama, jadi baca panduan di `node_modules/next/dist/docs/` sebelum memakai API-nya.

## Deploy

Aplikasi ini bisa di-deploy ke Vercel:

1. Hubungkan repo ke proyek Vercel.
2. Isi environment variable. `SEED_OWNER_*` tidak diperlukan di produksi.
3. Jalankan `npm run db:migrate` ke database produksi. Build tidak menjalankan migrasi secara otomatis.
4. Buat akun owner dengan `npm run user:create`. Jangan memakai `db:seed`.
5. Untuk fitur Unggah, siapkan bucket R2 privat:
   - CORS hanya mengizinkan `PUT` dari alamat aplikasi.
   - Lifecycle rule menghapus file setelah 90 hari.

Langkah 3 dan 4 memakai koneksi di `.env.local`, jadi pastikan isinya menunjuk ke database yang benar.

## Masalah umum

| Gejala | Penyebab dan solusi |
|---|---|
| `AUTH_JWT_SECRET must be set` | Secret belum diisi atau kurang dari 32 karakter |
| `DATABASE_URL is not set` | `.env.local` belum dibuat, atau server belum dijalankan ulang setelah diubah |
| Migrasi gagal karena role `anon` tidak ada | `scripts/local-supabase-stub.sql` belum dijalankan di Postgres lokal |
| `/docs` menjawab 404 | `DOCS_USERNAME` atau `DOCS_PASSWORD` kosong |
| Kode respons `18` | Token salah atau kedaluwarsa. Login ulang |
| Kode respons `19` | Layanan AI mati, kuotanya habis, atau `AI_SERVICE_*` salah |
| Kode respons `26` | Fitur ini hanya untuk owner |
| Kode respons `27` | R2 belum dikonfigurasi atau tidak bisa dihubungi |
| TypeScript tidak mengenal `PageProps` atau `LayoutProps` | Jalankan `npx next typegen` |

## Dokumentasi lain

| Dokumen | Isi |
|---|---|
| [`docs/RUNBOOK.md`](docs/RUNBOOK.md) | Instalasi dan cara menjalankan di komputer sendiri |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Arsitektur sistem, keputusan desain, dan risiko |
| [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) | Kontrak lengkap setiap endpoint |
| [`docs/DB_SCHEMA.md`](docs/DB_SCHEMA.md) | Rancangan tabel dan alasan keputusannya |
| [`docs/BACKEND.md`](docs/BACKEND.md) | Arsitektur backend |
| [`docs/AI_INTEGRATION.md`](docs/AI_INTEGRATION.md) | Hubungan aplikasi ini dengan `byn-ai-service` |
| [`docs/UPLOAD_REQUIREMENTS.md`](docs/UPLOAD_REQUIREMENTS.md) | Kebutuhan dan aturan fitur Unggah |
| [`docs/INTEGRATION.md`](docs/INTEGRATION.md) | Catatan perpindahan frontend dari data demo ke API |
| [`docs/CONTRACT_GAP_ANALYSIS.md`](docs/CONTRACT_GAP_ANALYSIS.md) | Perbandingan awal kontrak tim dengan implementasi |
