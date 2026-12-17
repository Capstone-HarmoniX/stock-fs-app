# Arsitektur sistem BYN

Dokumen ini menjelaskan susunan sistem BYN: bagian-bagiannya, alur request, keputusan desain, dan risikonya. Susunannya mengikuti [model C4](https://c4model.com/) dari gambaran luas ke rinci.

Bagian dalam layanan AI dijelaskan di [`byn-ai-service`](https://github.com/Capstone-HarmoniX/byn-ai-service).

## 1. Konteks sistem

```mermaid
flowchart LR
  U["Owner dan staf"] -->|"stok, pesanan, bon, tanya AI"| S["Sistem BYN"]
  S -->|"pertanyaan dan data terkait"| L["LLM luar<br/>Gemini, OpenRouter"]
```

## 2. Kontainer

![Browser memanggil Next.js dan mengunggah file ke Cloudflare R2. Next.js mengakses PostgreSQL, membaca file dari R2, dan memanggil layanan AI di VPS](architecture.png)

| Kontainer | Teknologi | Tanggung jawab |
|---|---|---|
| Aplikasi web dan API | Next.js 16, React 19 | Tampilan, login, aturan bisnis, riwayat chat |
| Database | PostgreSQL di Supabase, Drizzle ORM | Semua data bisnis |
| Penyimpanan file | Cloudflare R2, bucket privat | File impor `.xlsx` dan `.csv` |
| Layanan AI | FastAPI di Docker | Prediksi stok, chatbot, dan pencarian panduan |

## 3. Komponen aplikasi web

```mermaid
flowchart TD
  P["Halaman<br/>app, components/screens"] --> C["Pemanggil API<br/>lib/api"]
  C -->|"Bearer token"| H["Route handler<br/>app/api/v1"]
  H --> G["authed() dan validasi<br/>lib/server"]
  G --> V["Aturan bisnis<br/>lib/server/services"]
  V --> D[("PostgreSQL<br/>lib/db")]
  V --> R[("R2<br/>storage.ts")]
  V --> A["Layanan AI<br/>services/ai.ts"]
```

Route handler dibuat tipis: membaca input, memanggil service, lalu membungkus respons. Aturan bisnis hanya ada di service dan trigger database. Detailnya ada di [`BACKEND.md`](BACKEND.md).

## 4. Alur penting

### Mengirim pesanan

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js
  participant D as PostgreSQL
  B->>N: POST /api/v1/orders/{orderId}/deliver
  N->>D: Mulai transaksi, catat pelaku
  N->>D: Kunci baris produk (FOR UPDATE)
  alt Stok semua barang cukup
    N->>D: Tambah stock_movements, ubah status pesanan
    N-->>B: Berhasil
  else Ada stok yang kurang
    N->>D: Batalkan transaksi
    N-->>B: Ditolak
  end
```

### Mengunggah file

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js
  participant R as Cloudflare R2
  participant D as PostgreSQL
  B->>N: Minta link unggah (khusus owner)
  N-->>B: Link berlaku 5 menit
  B->>R: PUT file
  B->>N: Minta pratinjau
  N->>R: Baca file
  N-->>B: Hasil pemeriksaan
  B->>N: Simpan
  N->>D: Tulis data
```

Alur chat dan prediksi ada di [`AI_INTEGRATION.md`](AI_INTEGRATION.md).

## 5. Keamanan dan keandalan

| Hal | Penerapan |
|---|---|
| Login | Access token JWT berlaku 1 jam, refresh token 30 hari. Password di-hash dengan scrypt |
| Hak akses | Diperiksa di API pada setiap request. Impor dan pembatalan pembayaran khusus owner |
| Akses database | RLS aktif tanpa policy, jadi REST API bawaan Supabase tidak bisa membaca tabel |
| Rahasia | Key layanan AI dan R2 hanya ada di server |
| Privasi | Nama pelanggan yang dikenali dikirim ke AI sebagai kode, misalnya `TOKO-001` |
| Jejak perubahan | Trigger database mengisi pelaku dan `audit_log` |
| Layanan AI mati | Chat dan prediksi membalas kode `19`. Fitur lain tetap berjalan |
| Batas waktu | Prediksi 15 detik, chat 30 detik, baca file R2 20 detik |

## 6. Keputusan desain

| Keputusan | Alasan | Konsekuensi |
|---|---|---|
| Frontend dan backend dalam satu aplikasi Next.js | Satu repo dan satu deploy untuk tim kecil | Keduanya selalu dirilis bersama |
| Layanan AI dipisah | Model memakai pustaka Python | Ada kontrak API yang harus dijaga di dua repo |
| Browser tidak memanggil layanan AI | Key tidak terlihat dan data dipilih di server | Setiap chat melewati dua layanan |
| Stok dihitung dari `stock_movements` | Riwayat lengkap dan kesalahan bisa ditelusuri | Stok dibaca lewat view `product_stock` |
| Login sendiri, bukan Supabase Auth | Supabase cukup menjadi hosting Postgres | Keamanan login menjadi tanggung jawab tim |
| File diunggah langsung ke R2 | File tidak membebani server aplikasi | Bucket butuh aturan CORS |

Alasan rancangan tabel ada di [`DB_SCHEMA.md`](DB_SCHEMA.md).

## 7. Risiko yang diketahui

- **Token disimpan di `localStorage`.** Token bisa dicuri jika ada celah XSS.
- **Intent `pemesanan` dan `panduan` belum dikenal.** `lib/server/services/ai.ts` masih mencatat keduanya sebagai `lainnya`. Jawabannya tetap tampil.
- **Prediksi stok dibatasi 50 produk per permintaan** di `/predictions/stock`. Produk selebihnya tidak ikut diproses.
- **Layanan AI berjalan di satu VPS.** Jika VPS mati, chat dan prediksi tidak tersedia.
