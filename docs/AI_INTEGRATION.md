# Integrasi layanan AI

Menjelaskan cara aplikasi ini memakai [`byn-ai-service`](https://github.com/Capstone-HarmoniX/byn-ai-service), layanan FastAPI yang ada di repo terpisah.

## Pembagian tugas

| Repo | Tanggung jawab |
|---|---|
| `stock-fs-app` (repo ini) | Tampilan, login, database, aturan bisnis, riwayat chat, dan memilih data yang dikirim ke AI |
| `byn-ai-service` | Model prediksi permintaan, chatbot, dan pencarian panduan (RAG) |

Browser tidak pernah memanggil layanan AI secara langsung. Semua panggilan lewat server Next.js di `lib/server/services/ai.ts`, supaya API key tidak terlihat pengguna.

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js
  participant D as PostgreSQL
  participant A as byn-ai-service
  B->>N: POST /api/v1/chat
  N->>D: ambil stok, bon, atau penjualan yang relevan
  N->>N: ganti nama toko dengan kode
  N->>A: pertanyaan + data, X-API-Key
  A-->>N: jawaban, intent, answerType
  N->>N: kembalikan kode menjadi nama toko
  N->>D: simpan ke riwayat chat
  N-->>B: jawaban
```

## Endpoint yang dipakai

| Endpoint layanan AI | Dipanggil untuk | Batas waktu |
|---|---|---|
| `POST /api/v1/predict/stock` | `GET /api/v1/predictions/stock` | 15 detik |
| `POST /api/v1/predict/stock/weekly` | Ringkasan stok dan grafik stok vs prediksi di dashboard | 15 detik |
| `POST /api/v1/chat` | Halaman Asisten | 30 detik |

`byn-ai-service` juga punya endpoint `/api/v1/dashboard/*`, tetapi aplikasi ini tidak memakainya. Dashboard membaca database langsung.

## Prediksi stok

- Riwayat yang dikirim adalah penjualan dari pesanan terkirim selama 180 hari terakhir.
- Produk perlu punya penjualan di minimal 14 hari berbeda. Yang belum cukup dikembalikan di `insufficientHistory`, bukan dianggap error.
- Satu permintaan `/predictions/stock` memproses maksimal 50 produk.
- Layanan AI mengembalikan perkiraan permintaan, saran jumlah pesan ulang, dan status stok.
- Prediksi mingguan di dashboard memakai jumlah dus yang dipesan per minggu.

Model yang dipakai, perbandingannya, dan hasil evaluasinya dijelaskan di [README `byn-ai-service`](https://github.com/Capstone-HarmoniX/byn-ai-service#machine-learning-ml-untuk-prediksi-stok).

## Asisten

Server memilih data berdasarkan kata dalam pertanyaan:

| Topik | Contoh kata | Data yang dikirim |
|---|---|---|
| Stok | stok, habis, menipis, sisa | Stok dan batas minimum, maksimal 50 produk |
| Bon | bon, utang, tagihan, lunas | Sisa bon dan tanggal bon tertua, maksimal 50 pelanggan |
| Penjualan | laku, terjual, omzet | Total dus dan 5 produk terlaris selama 30 hari |

Jika tidak ada topik yang cocok, ketiganya dikirim.

**Privasi.** Nama pelanggan yang dikenali dalam pertanyaan diganti dengan kode seperti `TOKO-001`, begitu pula di data bon. Nama aslinya dipasang kembali setelah jawaban diterima.

## Menjalankan bersama di komputer sendiri

1. Jalankan `byn-ai-service` (butuh Python 3.11+ dan [uv](https://docs.astral.sh/uv/)):

   ```bash
   git clone https://github.com/Capstone-HarmoniX/byn-ai-service.git
   cd byn-ai-service
   uv sync --locked
   cp .env.example .env
   uv run --locked --env-file .env uvicorn app.main:app --reload
   ```

   Isi `AI_SERVICE_API_KEY` di `.env` sebelum menjalankan perintah terakhir. Chat juga membutuhkan `LLM_PROVIDER` dan `LLM_API_KEY`. Lihat [panduan Mulai cepat](https://github.com/Capstone-HarmoniX/byn-ai-service#mulai-cepat) untuk detailnya.

2. Di `.env.local` repo ini, isi dengan key yang sama:

   ```dotenv
   AI_SERVICE_URL=http://localhost:8000
   AI_SERVICE_API_KEY=key-yang-sama-dengan-layanan-ai
   ```

3. Jalankan ulang `npm run dev`. Status layanan AI bisa dilihat di <http://localhost:8000/api/v1/health>.

## Jika layanan AI bermasalah

| Kondisi | Yang terjadi di aplikasi |
|---|---|
| `AI_SERVICE_URL` kosong, layanan mati, atau melewati batas waktu | Kode `19`, HTTP 503 |
| Kuota atau batas permintaan habis | Kode `19`, HTTP 429 |
| API key tidak cocok | Kode `19`, HTTP 503. Penyebabnya tercatat di log server |
| Prediksi mingguan gagal | Dashboard tetap tampil, tetapi nilai prediksinya kosong |
