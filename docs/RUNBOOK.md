# Runbook: instalasi dan menjalankan di komputer sendiri

Panduan langkah demi langkah dari komputer kosong sampai aplikasi bisa dipakai, lengkap dengan hasil yang diharapkan di tiap langkah. Semua data berjalan di database lokal, jadi aman untuk dicoba.

- [Yang akan berjalan](#yang-akan-berjalan)
- [1. Periksa kebutuhan](#1-periksa-kebutuhan)
- [2. Instalasi](#2-instalasi)
- [3. Jalankan aplikasi](#3-jalankan-aplikasi)
- [4. Jalankan layanan AI (opsional)](#4-jalankan-layanan-ai-opsional)
- [Pemakaian sehari-hari](#pemakaian-sehari-hari)
- [Jika ada masalah](#jika-ada-masalah)

## Yang akan berjalan

| Bagian | Alamat | Wajib? | Tanpa bagian ini |
|---|---|---|---|
| Aplikasi web dan API (Next.js) | <http://localhost:3000> | Ya | |
| PostgreSQL (Docker) | `localhost:54329` | Ya | |
| Layanan AI (`byn-ai-service`) | <http://localhost:8000> | Tidak | Prediksi kosong dan Asisten tidak bisa menjawab |
| Cloudflare R2 | Layanan online | Tidak | Fitur Unggah tidak bisa dipakai |

## 1. Periksa kebutuhan

| Kebutuhan | Cara memeriksa | Hasil |
|---|---|---|
| Git | `git --version` | Versi apa saja |
| Node.js dan npm | `node -v` | `v22` atau lebih baru |
| Docker, dalam keadaan menyala | `docker ps` | Tabel container, bukan pesan error |
| Python, hanya untuk layanan AI | `python --version` (atau `python3`) | `3.11` atau lebih baru |
| [uv](https://docs.astral.sh/uv/getting-started/installation/), hanya untuk layanan AI | `uv --version` | Versi apa saja |

## 2. Instalasi

Bagian ini cukup dilakukan sekali.

### 2.1 Ambil kode dan pasang dependensi

```bash
git clone https://github.com/Capstone-HarmoniX/stock-fs-app.git
cd stock-fs-app
npm ci
```

Peringatan `npm warn` dan laporan `npm audit` boleh diabaikan. Jalankan semua perintah berikutnya dari folder `stock-fs-app`.

### 2.2 Nyalakan database

```bash
docker run -d --name byn-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=byn -p 54329:5432 postgres:17-alpine
```

Tunggu beberapa detik, lalu periksa:

```bash
docker exec byn-pg pg_isready -U postgres -d byn -h 127.0.0.1
```

Hasil: `127.0.0.1:5432 - accepting connections`. Jika belum, ulangi perintah itu beberapa detik lagi.

### 2.3 Buat role database

Migrasi membutuhkan role `anon` dan `authenticated`, yang tidak ada di Postgres biasa.

```bash
# macOS, Linux, Git Bash
docker exec -i byn-pg psql -U postgres -d byn < scripts/local-supabase-stub.sql
```

```powershell
# PowerShell
Get-Content scripts/local-supabase-stub.sql | docker exec -i byn-pg psql -U postgres -d byn
```

Hasil: `DO`.

### 2.4 Buat `.env.local`

Buat file `.env.local` di folder `stock-fs-app` dengan isi berikut:

```dotenv
AUTH_JWT_SECRET=ganti-dengan-hasil-perintah-di-bawah
DATABASE_URL=postgresql://postgres:postgres@localhost:54329/byn
DATABASE_URL_DIRECT=postgresql://postgres:postgres@localhost:54329/byn
SEED_OWNER_USERNAME=owner
SEED_OWNER_PASSWORD=owner-lokal-123
```

Buat nilai `AUTH_JWT_SECRET` dengan perintah ini, lalu salin hasilnya:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Variable lain bersifat opsional. Daftar lengkapnya ada di [README](../README.md#environment-variable).

### 2.5 Buat tabel dan data contoh

> [!WARNING]
> `db:seed` menghapus data bisnis di database yang ditunjuk `DATABASE_URL`. Pastikan isinya `localhost:54329` sebelum melanjutkan.

```bash
npm run db:migrate
npm run db:seed
```

Hasil `db:migrate`: `migrations applied successfully!`

Hasil `db:seed` (jumlah pesanan bisa berbeda, tergantung tanggal):

```text
Owner "owner" ready
Seeded 8 products, 6 stores, 59 orders in 0.9s
```

## 3. Jalankan aplikasi

```bash
npm run dev
```

1. Buka <http://localhost:3000>. Halaman login akan muncul.
2. Login dengan username `owner` dan password `owner-lokal-123`, sesuai `.env.local`. Akun ini hanya ada di database lokal.
3. Beranda menampilkan ringkasan stok dan transaksi dari data contoh.

Aplikasi siap dipakai. Untuk berhenti, tekan `Ctrl+C`.

**Mencoba peran staff.** Buat akun staff di terminal lain, lalu login dengan akun itu. Menu Unggah dan pembatalan pembayaran tidak tersedia untuk staff.

```bash
npm run user:create -- kasir password-kasir "Nama Kasir" staff
```

**Mencoba versi produksi.** Hentikan `npm run dev`, lalu jalankan:

```bash
npm run build
npm start
```

## 4. Jalankan layanan AI (opsional)

| Yang ingin dicoba | Yang dibutuhkan |
|---|---|
| Prediksi permintaan di dashboard | Layanan AI saja, tanpa API key berbayar |
| Asisten (chat) | Layanan AI dan API key LLM, misalnya dari [Google AI Studio](https://aistudio.google.com/apikey) |

### 4.1 Pasang layanan

Buka terminal baru di luar folder `stock-fs-app`:

```bash
git clone https://github.com/Capstone-HarmoniX/byn-ai-service.git
cd byn-ai-service
uv sync --locked
cp .env.example .env
```

### 4.2 Isi `.env` layanan AI

Ubah baris yang sudah ada di `byn-ai-service/.env`. `AI_SERVICE_API_KEY` boleh berisi teks apa saja, asalkan sama dengan yang ada di aplikasi web.

```dotenv
AI_SERVICE_API_KEY=key-lokal-bebas

# Hanya untuk Asisten
LLM_PROVIDER=gemini
LLM_API_KEY=isi-dengan-key-gemini
```

### 4.3 Jalankan dan periksa

```bash
uv run --locked --env-file .env uvicorn app.main:app --reload
```

Buka <http://localhost:8000/api/v1/health>. Hasilnya harus memuat `"status":"ok"` dan `"modelLoaded":true`. Jika key LLM sudah diisi, `llmConfigured` bernilai `true`.

### 4.4 Hubungkan ke aplikasi web

Tambahkan ke `stock-fs-app/.env.local`:

```dotenv
AI_SERVICE_URL=http://localhost:8000
AI_SERVICE_API_KEY=key-lokal-bebas
```

Hentikan `npm run dev` dengan `Ctrl+C`, lalu jalankan lagi. Dashboard sekarang menampilkan prediksi permintaan minggu depan, dan menu Asisten bisa menjawab jika key LLM sudah diisi.

Agar Asisten juga bisa mengutip panduan BYN, buat indeks dokumennya dengan [panduan di repo layanan AI](https://github.com/Capstone-HarmoniX/byn-ai-service/blob/main/docs/operasional.md#membuat-indeks-lokal).

## Pemakaian sehari-hari

| Kebutuhan | Perintah |
|---|---|
| Menyalakan lagi setelah komputer dimatikan | `docker start byn-pg`, lalu `npm run dev` |
| Menghentikan semuanya | `Ctrl+C` di setiap terminal, lalu `docker stop byn-pg`. Data tetap tersimpan |
| Memperbarui ke kode terbaru | `git pull`, `npm ci`, lalu `npm run db:migrate` |
| Mengembalikan data contoh | `npm run db:seed`. Data bisnis yang ada akan dihapus |
| Mengganti password pengguna | `npm run user:create -- owner password-baru` |
| Melihat isi database | `npm run db:studio` |

**Mengulang dari awal.** Perintah ini menghapus database lokal beserta seluruh isinya. Setelah itu, ulangi dari [langkah 2.2](#22-nyalakan-database).

```bash
docker rm -f -v byn-pg
```

## Jika ada masalah

| Gejala | Solusi |
|---|---|
| `Cannot connect to the Docker daemon` | Nyalakan Docker Desktop atau layanan Docker, lalu ulangi |
| `The container name "/byn-pg" is already in use` | Container sudah pernah dibuat. Jalankan `docker start byn-pg` |
| `port is already allocated` di port 54329 | Hapus container yang gagal dengan `docker rm byn-pg`. Ulangi langkah 2.2 dengan port lain, misalnya `-p 54330:5432`, dan sesuaikan kedua `DATABASE_URL` |
| `ECONNREFUSED` di port 54329 | Database belum menyala. Jalankan `docker start byn-pg` |
| `role "anon" does not exist` saat migrasi | Jalankan langkah 2.3, lalu ulangi `npm run db:migrate` |
| `Set SEED_OWNER_PASSWORD (min 8 chars)` | Isi `SEED_OWNER_PASSWORD` di `.env.local` dengan minimal 8 karakter |
| Aplikasi terbuka di port selain 3000 | Port 3000 sedang dipakai program lain. Buka alamat yang tertulis di terminal |
| Login gagal, padahal password benar | Password di `.env.local` baru berlaku setelah `npm run db:seed`. Untuk menggantinya tanpa menghapus data, pakai `npm run user:create` |
| Asisten menjawab "Layanan AI tidak tersedia" (kode `19`) | Periksa [status layanan AI](http://localhost:8000/api/v1/health). `llmConfigured` harus `true`, dan `AI_SERVICE_API_KEY` di kedua file harus sama |
| `/predictions/stock` mengembalikan daftar kosong | Wajar untuk data contoh. Endpoint itu membutuhkan minimal 14 hari penjualan per produk. Prediksi di dashboard tidak terpengaruh |

Masalah lain ada di [README](../README.md#masalah-umum).
