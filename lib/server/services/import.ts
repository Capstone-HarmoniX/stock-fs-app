import ExcelJS from "exceljs";
import { eq, sql } from "drizzle-orm";
import { getDb, schema, withUser } from "@/lib/db";
import { ApiError, CODES } from "../http";
import type { Ctx } from "../route";
import { findOrCreateCategory } from "./catalog";
import { today } from "./common";
import { findOrCreateStore, normalizePhone, type StoreType } from "./stores";
import type { PaymentMethod } from "./orders";

const { products, productStock, stockMovements, stores, orders, orderItems, payments, paymentEntries } = schema;

/* ------------------------------------------------------------------ types */

export const IMPORT_ENTITIES = ["products", "orders", "stores"] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];

export function isImportEntity(value: string): value is ImportEntity {
  return (IMPORT_ENTITIES as readonly string[]).includes(value);
}

export type PreviewRowStatus = "valid" | "warning" | "dropped";

export interface PreviewRow {
  rowNumber: number;
  status: PreviewRowStatus;
  reasons: string[];
  raw: Record<string, string>;
  summary: string;
}

export interface CleanProductRow {
  rowNumber: number;
  name: string;
  category: string;
  pricePerDusRp: number;
  initialStockDus: number;
  minStockDus: number;
  mode: "create" | "add_stock";
}

export interface CleanStoreRow {
  rowNumber: number;
  name: string;
  type: StoreType;
  area: string;
  phone: string | null;
  notes: string | null;
}

export interface CleanOrderRow {
  rowNumber: number;
  orderRef: string | null;
  customerName: string;
  productName: string;
  qtyDus: number;
  paymentMethod: PaymentMethod;
  orderDate: string;
  scheduledDeliveryDate: string | null;
}

export type CleanRowMap = {
  products: CleanProductRow;
  stores: CleanStoreRow;
  orders: CleanOrderRow;
};

export interface ImportPreviewResult<E extends ImportEntity = ImportEntity> {
  entity: E;
  fileName: string;
  totalRows: number;
  validCount: number;
  warningCount: number;
  droppedCount: number;
  hasIssues: boolean;
  rows: PreviewRow[];
  cleanRows: CleanRowMap[E][];
}

export interface ImportCommitResult {
  entity: ImportEntity;
  insertedCount: number;
  stockAddedCount: number;
  totalAddedDus: number;
  skippedCount: number;
  message: string;
}

/* -------------------------------------------------------------- constants */

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 2000;
const NULL_TOKENS = new Set(["", "null", "n/a", "na", "none", "undefined", "-", "–", "—"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface TemplateColumn {
  key: string;
  header: string;
  required: boolean;
  width: number;
  note: string;
  example: (string | number)[];
}

const TEMPLATES: Record<ImportEntity, { sheetName: string; fileName: string; columns: TemplateColumn[] }> = {
  products: {
    sheetName: "Stok Produk",
    fileName: "template-stok",
    columns: [
      { key: "nama_produk", header: "nama_produk", required: true, width: 28, note: "Wajib, unik", example: ["Air Mineral Gelas 240 ml", "Teh Botol 350 ml"] },
      { key: "kategori", header: "kategori", required: true, width: 18, note: "Wajib (otomatis dibuat jika baru)", example: ["Air Mineral", "Teh"] },
      { key: "harga_per_dus", header: "harga_per_dus", required: true, width: 16, note: "Wajib, angka > 0 (Rp)", example: [30000, 48000] },
      { key: "stok_awal", header: "stok_awal", required: false, width: 14, note: "Opsional, angka >= 0 (dus)", example: [50, 25] },
      { key: "stok_minimum", header: "stok_minimum", required: false, width: 14, note: "Opsional, angka >= 0 (dus)", example: [10, 5] },
    ],
  },
  stores: {
    sheetName: "Pelanggan",
    fileName: "template-pelanggan",
    columns: [
      { key: "nama_pelanggan", header: "nama_pelanggan", required: true, width: 26, note: "Wajib, unik", example: ["Toko Sumber Rejeki", "Agen Berkah Jaya"] },
      { key: "jenis", header: "jenis", required: false, width: 12, note: "Opsional: toko / agen (default: toko)", example: ["toko", "agen"] },
      { key: "area", header: "area", required: false, width: 20, note: "Opsional", example: ["Pasar Baru", "Jl. Merdeka"] },
      { key: "telepon", header: "telepon", required: false, width: 18, note: "Opsional, 8-15 digit", example: ["081234567890", "082198765432"] },
      { key: "catatan", header: "catatan", required: false, width: 28, note: "Opsional", example: ["Buka pagi jam 07.00", "Langganan tempo 7 hari"] },
    ],
  },
  orders: {
    sheetName: "Pesanan",
    fileName: "template-pesanan",
    columns: [
      { key: "kode_pesanan", header: "kode_pesanan", required: false, width: 16, note: "Opsional; kode sama digabung jadi 1 pesanan", example: ["ORD-001", "ORD-001"] },
      { key: "nama_pelanggan", header: "nama_pelanggan", required: true, width: 24, note: "Wajib", example: ["Toko Sumber Rejeki", "Toko Sumber Rejeki"] },
      { key: "nama_produk", header: "nama_produk", required: true, width: 26, note: "Wajib, harus sudah ada di Stok", example: ["Air Mineral Gelas 240 ml", "Teh Botol 350 ml"] },
      { key: "jumlah_dus", header: "jumlah_dus", required: true, width: 14, note: "Wajib, angka > 0", example: [5, 3] },
      { key: "metode_bayar", header: "metode_bayar", required: true, width: 15, note: "Wajib: cash / bon (bon khusus agen)", example: ["cash", "cash"] },
      { key: "tanggal_pesan", header: "tanggal_pesan", required: false, width: 16, note: "Opsional (YYYY-MM-DD, default hari ini)", example: ["2026-05-01", "2026-05-01"] },
      { key: "tanggal_kirim", header: "tanggal_kirim", required: false, width: 16, note: "Opsional (YYYY-MM-DD, >= tanggal_pesan)", example: ["2026-05-02", "2026-05-02"] },
    ],
  },
};

const HEADER_ALIASES: Record<ImportEntity, Record<string, string>> = {
  products: {
    nama_produk: "nama_produk",
    namaproduk: "nama_produk",
    produk: "nama_produk",
    nama: "nama_produk",
    name: "nama_produk",
    product_name: "nama_produk",
    product: "nama_produk",
    kategori: "kategori",
    category: "kategori",
    kategori_produk: "kategori",
    harga_per_dus: "harga_per_dus",
    hargaperdus: "harga_per_dus",
    price_per_dus_rp: "harga_per_dus",
    priceperdus: "harga_per_dus",
    harga: "harga_per_dus",
    price: "harga_per_dus",
    stok_awal: "stok_awal",
    stokawal: "stok_awal",
    initial_stock_dus: "stok_awal",
    initialstock: "stok_awal",
    stok: "stok_awal",
    stock: "stok_awal",
    stock_dus: "stok_awal",
    qty: "stok_awal",
    stok_minimum: "stok_minimum",
    stokminimum: "stok_minimum",
    min_stock_dus: "stok_minimum",
    minstock: "stok_minimum",
    min_stock: "stok_minimum",
    minimum: "stok_minimum",
  },
  stores: {
    nama_pelanggan: "nama_pelanggan",
    namapelanggan: "nama_pelanggan",
    nama_toko: "nama_pelanggan",
    namatoko: "nama_pelanggan",
    pelanggan: "nama_pelanggan",
    toko: "nama_pelanggan",
    nama: "nama_pelanggan",
    name: "nama_pelanggan",
    customer_name: "nama_pelanggan",
    store_name: "nama_pelanggan",
    jenis: "jenis",
    type: "jenis",
    tipe: "jenis",
    store_type: "jenis",
    area: "area",
    wilayah: "area",
    alamat: "area",
    lokasi: "area",
    telepon: "telepon",
    phone: "telepon",
    no_hp: "telepon",
    nohp: "telepon",
    hp: "telepon",
    telp: "telepon",
    no_telp: "telepon",
    catatan: "catatan",
    notes: "catatan",
    note: "catatan",
    keterangan: "catatan",
  },
  orders: {
    kode_pesanan: "kode_pesanan",
    kodepesanan: "kode_pesanan",
    order_ref: "kode_pesanan",
    orderref: "kode_pesanan",
    no_nota: "kode_pesanan",
    nota: "kode_pesanan",
    ref: "kode_pesanan",
    kode: "kode_pesanan",
    nama_pelanggan: "nama_pelanggan",
    namapelanggan: "nama_pelanggan",
    customer_name: "nama_pelanggan",
    customername: "nama_pelanggan",
    pelanggan: "nama_pelanggan",
    toko: "nama_pelanggan",
    nama_toko: "nama_pelanggan",
    nama_produk: "nama_produk",
    namaproduk: "nama_produk",
    product_name: "nama_produk",
    productname: "nama_produk",
    produk: "nama_produk",
    barang: "nama_produk",
    jumlah_dus: "jumlah_dus",
    jumlahdus: "jumlah_dus",
    qty_dus: "jumlah_dus",
    qtydus: "jumlah_dus",
    qty: "jumlah_dus",
    jumlah: "jumlah_dus",
    dus: "jumlah_dus",
    metode_bayar: "metode_bayar",
    metodebayar: "metode_bayar",
    payment_method: "metode_bayar",
    paymentmethod: "metode_bayar",
    pembayaran: "metode_bayar",
    metode: "metode_bayar",
    tanggal_pesan: "tanggal_pesan",
    tanggalpesan: "tanggal_pesan",
    order_date: "tanggal_pesan",
    orderdate: "tanggal_pesan",
    tanggal: "tanggal_pesan",
    tanggal_kirim: "tanggal_kirim",
    tanggalkirim: "tanggal_kirim",
    scheduled_delivery_date: "tanggal_kirim",
    jadwal_kirim: "tanggal_kirim",
  },
};

/* -------------------------------------------------------------- templates */

export async function generateTemplate(
  entity: ImportEntity,
  format: "xlsx" | "csv",
): Promise<{ body: Uint8Array; contentType: string; fileName: string }> {
  const spec = TEMPLATES[entity];
  if (format === "csv") {
    const headerLine = spec.columns.map((c) => c.header).join(",");
    const rowCount = spec.columns[0].example.length;
    const lines = [headerLine];
    for (let i = 0; i < rowCount; i++) {
      lines.push(
        spec.columns
          .map((c) => {
            const val = String(c.example[i] ?? "");
            return /[",\n\r]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
          })
          .join(","),
      );
    }
    const csv = "\uFEFF" + lines.join("\r\n") + "\r\n";
    return {
      body: new TextEncoder().encode(csv),
      contentType: "text/csv; charset=utf-8",
      fileName: `${spec.fileName}.csv`,
    };
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(spec.sheetName);
  ws.columns = spec.columns.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF2F6" } };

  const rowCount = spec.columns[0].example.length;
  for (let i = 0; i < rowCount; i++) {
    const obj: Record<string, string | number> = {};
    for (const c of spec.columns) obj[c.key] = c.example[i] ?? "";
    ws.addRow(obj);
  }

  const guide = wb.addWorksheet("Panduan");
  guide.columns = [
    { header: "Kolom", key: "col", width: 22 },
    { header: "Wajib?", key: "req", width: 12 },
    { header: "Keterangan", key: "note", width: 46 },
  ];
  guide.getRow(1).font = { bold: true };
  for (const c of spec.columns) {
    guide.addRow({ col: c.header, req: c.required ? "Wajib" : "Opsional", note: c.note });
  }

  const buf = await wb.xlsx.writeBuffer();
  return {
    body: new Uint8Array(buf),
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    fileName: `${spec.fileName}.xlsx`,
  };
}

/* ---------------------------------------------------------------- parsers */

function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

function cleanCellValue(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, "0");
    const d = String(raw.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === "object") {
    const obj = raw as { text?: unknown; result?: unknown; richText?: { text: string }[] };
    if (obj.result !== undefined) return cleanCellValue(obj.result);
    if (obj.text !== undefined) return cleanCellValue(obj.text);
    if (Array.isArray(obj.richText)) return obj.richText.map((r) => r.text).join("").trim();
  }
  return String(raw).trim();
}

function isNullish(value: string | undefined): boolean {
  if (value === undefined) return true;
  return NULL_TOKENS.has(value.trim().toLowerCase());
}

/** RFC-4180 CSV parser with automatic delimiter detection (`,` vs `;`). */
function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const commas = (firstLine.match(/,/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  const delim = semis > commas ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

interface ParsedRow {
  rowNumber: number;
  fields: Record<string, string>;
}

async function parseUploadedFile(entity: ImportEntity, file: File): Promise<ParsedRow[]> {
  if (file.size === 0) throw new ApiError(CODES.EMPTY, "File kosong.");
  if (file.size > MAX_FILE_BYTES) throw new ApiError(CODES.FORMAT, "Ukuran file maksimal 5 MB.");

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext !== "csv" && ext !== "xlsx") {
    throw new ApiError(CODES.FORMAT, "Format file harus .csv atau .xlsx.");
  }

  let matrix: { rowNumber: number; cells: string[] }[] = [];

  if (ext === "csv") {
    const text = await file.text();
    const rawRows = parseCsvMatrix(text);
    matrix = rawRows.map((cells, idx) => ({ rowNumber: idx + 1, cells }));
  } else {
    const wb = new ExcelJS.Workbook();
    try {
      const ab = await file.arrayBuffer();
      await wb.xlsx.load(ab);
    } catch {
      throw new ApiError(CODES.FORMAT, "File Excel (.xlsx) tidak dapat dibaca. Pastikan file tidak rusak.");
    }
    const ws = wb.worksheets[0];
    if (!ws) throw new ApiError(CODES.EMPTY, "Workbook Excel tidak memiliki sheet.");
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const cells: string[] = [];
      for (let c = 1; c <= row.cellCount; c++) {
        cells.push(cleanCellValue(row.getCell(c).value));
      }
      if (cells.some((v) => v !== "")) {
        matrix.push({ rowNumber, cells });
      }
    });
  }

  if (matrix.length < 2) {
    throw new ApiError(CODES.EMPTY, "File tidak memiliki baris data (hanya header atau kosong).");
  }

  const headerCells = matrix[0].cells;
  const aliases = HEADER_ALIASES[entity];
  const colKeys = headerCells.map((h) => aliases[normalizeHeader(h)] ?? normalizeHeader(h));
  const dataRows = matrix.slice(1);
  if (dataRows.length > MAX_ROWS) {
    throw new ApiError(CODES.FORMAT, `Maksimal ${MAX_ROWS} baris per unggahan.`);
  }

  return dataRows.map(({ rowNumber, cells }) => {
    const fields: Record<string, string> = {};
    for (let i = 0; i < colKeys.length; i++) {
      const key = colKeys[i];
      if (!key) continue;
      if (fields[key] === undefined) fields[key] = cells[i] ?? "";
    }
    return { rowNumber, fields };
  });
}

/* --------------------------------------------------------- field parsers */

function parseIntStrict(raw: string | undefined): { empty: boolean; value: number | null; negative: boolean } {
  if (isNullish(raw)) return { empty: true, value: null, negative: false };
  // Strip currency prefix "Rp" and thousand separators if user typed "30.000" or "30,000"
  const cleaned = raw!.trim().replace(/^rp\.?\s*/i, "").replace(/\s+/g, "");
  // Reject non-numeric strings early
  if (!/^-?\d+(?:[.,]\d+)?$/.test(cleaned)) return { empty: false, value: null, negative: false };
  // If formatted like 30.000 (3 digits after dot/comma and no decimals), treat as thousand separator
  const normalized = /^-?\d{1,3}(?:\.\d{3})+$/.test(cleaned)
    ? cleaned.replace(/\./g, "")
    : /^-?\d{1,3}(?:,\d{3})+$/.test(cleaned)
      ? cleaned.replace(/,/g, "")
      : cleaned;
  const n = Number(normalized);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return { empty: false, value: null, negative: n < 0 };
  return { empty: false, value: n, negative: n < 0 };
}

function parseDateValue(raw: string | undefined): { empty: boolean; value: string | null } {
  if (isNullish(raw)) return { empty: true, value: null };
  const s = raw!.trim();
  if (DATE_RE.test(s)) {
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return { empty: false, value: s };
    }
    return { empty: false, value: null };
  }
  // Also accept DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return { empty: false, value: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` };
    }
  }
  return { empty: false, value: null };
}

function parsePaymentMethod(raw: string | undefined): PaymentMethod | null {
  if (isNullish(raw)) return null;
  const s = raw!.trim().toLowerCase();
  if (s === "cash" || s === "lunas" || s === "tunai") return "cash";
  if (s === "bon" || s === "tempo" || s === "kredit") return "bon";
  return null;
}

function parseStoreType(raw: string | undefined): { empty: boolean; value: StoreType | null } {
  if (isNullish(raw)) return { empty: true, value: "toko" };
  const s = raw!.trim().toLowerCase();
  if (s === "toko" || s === "agen") return { empty: false, value: s };
  return { empty: false, value: null };
}

function keyOf(s: string): string {
  return s.trim().toLowerCase();
}

/* ----------------------------------------------------------- preprocess */

async function preprocessProducts(rows: ParsedRow[]): Promise<{ preview: PreviewRow[]; clean: CleanProductRow[] }> {
  const db = getDb();
  const existingRows = await db
    .select({
      id: products.id,
      name: products.name,
      stockDus: sql<number>`coalesce(${productStock.stockDus}, 0)`.mapWith(Number),
    })
    .from(products)
    .leftJoin(productStock, eq(productStock.productId, products.id));

  const existingByName = new Map(existingRows.map((p) => [keyOf(p.name), p]));
  const seenInFile = new Set<string>();

  const preview: PreviewRow[] = [];
  const clean: CleanProductRow[] = [];

  for (const { rowNumber, fields } of rows) {
    const reasons: string[] = [];
    const name = isNullish(fields.nama_produk) ? "" : fields.nama_produk.trim();
    const category = isNullish(fields.kategori) ? "" : fields.kategori.trim();
    const price = parseIntStrict(fields.harga_per_dus);
    const initialStock = parseIntStrict(fields.stok_awal);
    const minStock = parseIntStrict(fields.stok_minimum);

    if (!name) reasons.push("nama_produk kosong/null");
    else if (name.length > 100) reasons.push("nama_produk melebihi 100 karakter");

    if (!category) reasons.push("kategori kosong/null");
    else if (category.length > 50) reasons.push("kategori melebihi 50 karakter");

    if (price.empty) reasons.push("harga_per_dus kosong/null");
    else if (price.value === null) reasons.push("harga_per_dus bukan angka bulat");
    else if (price.value <= 0) reasons.push("harga_per_dus bernilai minus atau 0");

    let stockVal = 0;
    if (!initialStock.empty) {
      if (initialStock.value === null) reasons.push("stok_awal bukan angka bulat");
      else if (initialStock.value < 0) reasons.push("stok_awal bernilai minus");
      else stockVal = initialStock.value;
    }

    let minVal = 0;
    if (!minStock.empty) {
      if (minStock.value === null) reasons.push("stok_minimum bukan angka bulat");
      else if (minStock.value < 0) reasons.push("stok_minimum bernilai minus");
      else minVal = minStock.value;
    }

    if (reasons.length > 0) {
      preview.push({
        rowNumber,
        status: "dropped",
        reasons,
        raw: fields,
        summary: name || "(Tanpa nama produk)",
      });
      continue;
    }

    const k = keyOf(name);
    const existing = existingByName.get(k);
    const alreadyInFile = seenInFile.has(k);

    if (existing) {
      if (stockVal <= 0) {
        preview.push({
          rowNumber,
          status: "dropped",
          reasons: [`Produk "${existing.name}" sudah ada dan stok_awal 0 (tidak ada penambahan stok)`],
          raw: fields,
          summary: existing.name,
        });
        continue;
      }
      preview.push({
        rowNumber,
        status: "warning",
        reasons: [`Produk sudah ada (stok saat ini ${existing.stockDus} dus) — stok akan ditambah +${stockVal} dus`],
        raw: fields,
        summary: `${existing.name} (+${stockVal} dus)`,
      });
      clean.push({
        rowNumber,
        name: existing.name,
        category,
        pricePerDusRp: price.value!,
        initialStockDus: stockVal,
        minStockDus: minVal,
        mode: "add_stock",
      });
      continue;
    }

    if (alreadyInFile) {
      if (stockVal <= 0) {
        preview.push({
          rowNumber,
          status: "dropped",
          reasons: ["Duplikat nama produk di dalam file tanpa tambahan stok"],
          raw: fields,
          summary: name,
        });
        continue;
      }
      preview.push({
        rowNumber,
        status: "warning",
        reasons: [`Nama produk dobel di file — stok +${stockVal} dus akan digabung ke baris sebelumnya`],
        raw: fields,
        summary: `${name} (+${stockVal} dus)`,
      });
      clean.push({
        rowNumber,
        name,
        category,
        pricePerDusRp: price.value!,
        initialStockDus: stockVal,
        minStockDus: minVal,
        mode: "add_stock",
      });
      continue;
    }

    seenInFile.add(k);
    preview.push({
      rowNumber,
      status: "valid",
      reasons: [],
      raw: fields,
      summary: `${name} · ${category} · Rp${price.value!.toLocaleString("id-ID")} · ${stockVal} dus`,
    });
    clean.push({
      rowNumber,
      name,
      category,
      pricePerDusRp: price.value!,
      initialStockDus: stockVal,
      minStockDus: minVal,
      mode: "create",
    });
  }

  return { preview, clean };
}

async function preprocessStores(rows: ParsedRow[]): Promise<{ preview: PreviewRow[]; clean: CleanStoreRow[] }> {
  const db = getDb();
  const existing = await db.select({ name: stores.name }).from(stores);
  const existingSet = new Set(existing.map((s) => keyOf(s.name)));
  const seenInFile = new Set<string>();

  const preview: PreviewRow[] = [];
  const clean: CleanStoreRow[] = [];

  for (const { rowNumber, fields } of rows) {
    const reasons: string[] = [];
    const name = isNullish(fields.nama_pelanggan) ? "" : fields.nama_pelanggan.trim();
    const typeParsed = parseStoreType(fields.jenis);
    const area = isNullish(fields.area) ? "" : fields.area.trim();
    const notes = isNullish(fields.catatan) ? null : fields.catatan.trim();

    if (!name) reasons.push("nama_pelanggan kosong/null");
    else if (name.length > 100) reasons.push("nama_pelanggan melebihi 100 karakter");

    if (typeParsed.value === null) reasons.push("jenis harus 'toko' atau 'agen'");
    if (area.length > 100) reasons.push("area melebihi 100 karakter");
    if (notes && notes.length > 500) reasons.push("catatan melebihi 500 karakter");

    let phone: string | null = null;
    if (!isNullish(fields.telepon)) {
      try {
        phone = normalizePhone(fields.telepon);
      } catch {
        reasons.push("telepon tidak valid (harus 8-15 digit angka)");
      }
    }

    const k = name ? keyOf(name) : "";
    if (k && existingSet.has(k)) reasons.push("Pelanggan sudah terdaftar di sistem");
    else if (k && seenInFile.has(k)) reasons.push("Duplikat nama pelanggan di dalam file");

    if (reasons.length > 0) {
      preview.push({
        rowNumber,
        status: "dropped",
        reasons,
        raw: fields,
        summary: name || "(Tanpa nama pelanggan)",
      });
      continue;
    }

    seenInFile.add(k);
    preview.push({
      rowNumber,
      status: "valid",
      reasons: [],
      raw: fields,
      summary: `${name} · ${typeParsed.value}${area ? ` · ${area}` : ""}`,
    });
    clean.push({
      rowNumber,
      name,
      type: typeParsed.value!,
      area,
      phone,
      notes,
    });
  }

  return { preview, clean };
}

async function preprocessOrders(ctx: Ctx, rows: ParsedRow[]): Promise<{ preview: PreviewRow[]; clean: CleanOrderRow[] }> {
  const db = getDb();
  const [existingProducts, existingStores] = await Promise.all([
    db.select({ id: products.id, name: products.name, archived: products.archived }).from(products),
    db.select({ id: stores.id, name: stores.name, type: stores.type, archived: stores.archived }).from(stores),
  ]);

  const productMap = new Map(existingProducts.map((p) => [keyOf(p.name), p]));
  const storeMap = new Map(existingStores.map((s) => [keyOf(s.name), s]));
  const defaultOrderDate = today(ctx);

  // Track group consistency when `kode_pesanan` is shared across rows.
  const groups = new Map<
    string,
    { customerKey: string; paymentMethod: PaymentMethod; orderDate: string; scheduledDeliveryDate: string | null; products: Set<string> }
  >();

  const preview: PreviewRow[] = [];
  const clean: CleanOrderRow[] = [];

  for (const { rowNumber, fields } of rows) {
    const reasons: string[] = [];
    const warnings: string[] = [];

    const orderRef = isNullish(fields.kode_pesanan) ? null : fields.kode_pesanan.trim();
    const customerName = isNullish(fields.nama_pelanggan) ? "" : fields.nama_pelanggan.trim();
    const productName = isNullish(fields.nama_produk) ? "" : fields.nama_produk.trim();
    const qty = parseIntStrict(fields.jumlah_dus);
    const method = parsePaymentMethod(fields.metode_bayar);
    const orderDateParsed = parseDateValue(fields.tanggal_pesan);
    const deliveryDateParsed = parseDateValue(fields.tanggal_kirim);

    if (!customerName) reasons.push("nama_pelanggan kosong/null");
    else if (customerName.length > 100) reasons.push("nama_pelanggan melebihi 100 karakter");

    if (!productName) reasons.push("nama_produk kosong/null");
    const prod = productName ? productMap.get(keyOf(productName)) : undefined;
    if (productName && !prod) reasons.push(`Produk "${productName}" belum terdaftar di Stok`);
    else if (prod?.archived) reasons.push(`Produk "${prod.name}" sedang diarsipkan`);

    if (qty.empty) reasons.push("jumlah_dus kosong/null");
    else if (qty.value === null) reasons.push("jumlah_dus bukan angka bulat");
    else if (qty.value <= 0) reasons.push("jumlah_dus bernilai minus atau 0");

    if (!method) reasons.push("metode_bayar kosong atau bukan 'cash'/'bon'");

    let orderDate = defaultOrderDate;
    if (!orderDateParsed.empty) {
      if (!orderDateParsed.value) reasons.push("tanggal_pesan tidak valid (gunakan YYYY-MM-DD)");
      else orderDate = orderDateParsed.value;
    }

    let scheduledDeliveryDate: string | null = null;
    if (!deliveryDateParsed.empty) {
      if (!deliveryDateParsed.value) reasons.push("tanggal_kirim tidak valid (gunakan YYYY-MM-DD)");
      else scheduledDeliveryDate = deliveryDateParsed.value;
    }

    if (scheduledDeliveryDate && scheduledDeliveryDate < orderDate) {
      reasons.push("tanggal_kirim tidak boleh lebih awal dari tanggal_pesan");
    }

    const existingStore = customerName ? storeMap.get(keyOf(customerName)) : undefined;
    if (existingStore?.archived) {
      reasons.push(`Pelanggan "${existingStore.name}" sedang diarsipkan`);
    }
    const effectiveType: StoreType = existingStore?.type ?? "toko";
    if (method === "bon" && effectiveType === "toko") {
      reasons.push("Pelanggan tipe toko hanya bisa bayar cash/lunas (bon khusus agen)");
    }

    // Group consistency check for multi-item orders sharing `kode_pesanan`
    if (reasons.length === 0 && orderRef) {
      const gKey = keyOf(orderRef);
      const existingGroup = groups.get(gKey);
      const pKey = keyOf(prod!.name);
      if (existingGroup) {
        if (existingGroup.customerKey !== keyOf(customerName)) {
          reasons.push(`kode_pesanan "${orderRef}" punya nama_pelanggan berbeda dari baris sebelumnya`);
        }
        if (existingGroup.paymentMethod !== method) {
          reasons.push(`kode_pesanan "${orderRef}" punya metode_bayar berbeda dari baris sebelumnya`);
        }
        if (existingGroup.orderDate !== orderDate) {
          reasons.push(`kode_pesanan "${orderRef}" punya tanggal_pesan berbeda dari baris sebelumnya`);
        }
        if (existingGroup.products.has(pKey)) {
          reasons.push(`Produk "${prod!.name}" muncul dua kali di kode_pesanan "${orderRef}"`);
        }
      }
    }

    if (reasons.length > 0) {
      preview.push({
        rowNumber,
        status: "dropped",
        reasons,
        raw: fields,
        summary: [customerName || "(Tanpa pelanggan)", productName || "(Tanpa produk)"].join(" · "),
      });
      continue;
    }

    if (!existingStore) {
      warnings.push(`Pelanggan "${customerName}" belum terdaftar — akan otomatis dibuat sebagai toko`);
    }

    if (orderRef) {
      const gKey = keyOf(orderRef);
      const existingGroup = groups.get(gKey);
      if (existingGroup) {
        existingGroup.products.add(keyOf(prod!.name));
      } else {
        groups.set(gKey, {
          customerKey: keyOf(customerName),
          paymentMethod: method!,
          orderDate,
          scheduledDeliveryDate,
          products: new Set([keyOf(prod!.name)]),
        });
      }
    }

    preview.push({
      rowNumber,
      status: warnings.length > 0 ? "warning" : "valid",
      reasons: warnings,
      raw: fields,
      summary: `${orderRef ? `[${orderRef}] ` : ""}${existingStore?.name ?? customerName} · ${prod!.name} × ${qty.value} dus (${method})`,
    });
    clean.push({
      rowNumber,
      orderRef,
      customerName: existingStore?.name ?? customerName,
      productName: prod!.name,
      qtyDus: qty.value!,
      paymentMethod: method!,
      orderDate,
      scheduledDeliveryDate,
    });
  }

  return { preview, clean };
}

/* --------------------------------------------------------- public service */

export async function previewImport<E extends ImportEntity>(
  ctx: Ctx,
  entity: E,
  file: File,
): Promise<ImportPreviewResult<E>> {
  const parsed = await parseUploadedFile(entity, file);

  let preview: PreviewRow[];
  let cleanRows: CleanRowMap[E][];

  if (entity === "products") {
    const res = await preprocessProducts(parsed);
    preview = res.preview;
    cleanRows = res.clean as CleanRowMap[E][];
  } else if (entity === "stores") {
    const res = await preprocessStores(parsed);
    preview = res.preview;
    cleanRows = res.clean as CleanRowMap[E][];
  } else {
    const res = await preprocessOrders(ctx, parsed);
    preview = res.preview;
    cleanRows = res.clean as CleanRowMap[E][];
  }

  const validCount = preview.filter((r) => r.status === "valid").length;
  const warningCount = preview.filter((r) => r.status === "warning").length;
  const droppedCount = preview.filter((r) => r.status === "dropped").length;

  return {
    entity,
    fileName: file.name,
    totalRows: preview.length,
    validCount,
    warningCount,
    droppedCount,
    hasIssues: warningCount > 0 || droppedCount > 0,
    rows: preview,
    cleanRows,
  };
}

function toParsedRows(entity: ImportEntity, rawRows: unknown[]): ParsedRow[] {
  return rawRows.map((item, idx) => {
    const rec = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    const rowNumber = typeof rec.rowNumber === "number" ? rec.rowNumber : idx + 2;
    const fields: Record<string, string> = {};
    if (entity === "products") {
      fields.nama_produk = cleanCellValue(rec.name ?? rec.nama_produk);
      fields.kategori = cleanCellValue(rec.category ?? rec.kategori);
      fields.harga_per_dus = cleanCellValue(rec.pricePerDusRp ?? rec.harga_per_dus);
      fields.stok_awal = cleanCellValue(rec.initialStockDus ?? rec.stok_awal);
      fields.stok_minimum = cleanCellValue(rec.minStockDus ?? rec.stok_minimum);
    } else if (entity === "stores") {
      fields.nama_pelanggan = cleanCellValue(rec.name ?? rec.nama_pelanggan);
      fields.jenis = cleanCellValue(rec.type ?? rec.jenis);
      fields.area = cleanCellValue(rec.area);
      fields.telepon = cleanCellValue(rec.phone ?? rec.telepon);
      fields.catatan = cleanCellValue(rec.notes ?? rec.catatan);
    } else {
      fields.kode_pesanan = cleanCellValue(rec.orderRef ?? rec.kode_pesanan);
      fields.nama_pelanggan = cleanCellValue(rec.customerName ?? rec.nama_pelanggan);
      fields.nama_produk = cleanCellValue(rec.productName ?? rec.nama_produk);
      fields.jumlah_dus = cleanCellValue(rec.qtyDus ?? rec.jumlah_dus);
      fields.metode_bayar = cleanCellValue(rec.paymentMethod ?? rec.metode_bayar);
      fields.tanggal_pesan = cleanCellValue(rec.orderDate ?? rec.tanggal_pesan);
      fields.tanggal_kirim = cleanCellValue(rec.scheduledDeliveryDate ?? rec.tanggal_kirim);
    }
    return { rowNumber, fields };
  });
}

export async function commitImport(ctx: Ctx, entity: ImportEntity, rawRows: unknown[]): Promise<ImportCommitResult> {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    throw new ApiError(CODES.EMPTY, "Tidak ada data valid untuk disimpan.");
  }
  if (rawRows.length > MAX_ROWS) {
    throw new ApiError(CODES.FORMAT, `Maksimal ${MAX_ROWS} baris per impor.`);
  }

  const parsed = toParsedRows(entity, rawRows);

  if (entity === "products") {
    const { preview, clean } = await preprocessProducts(parsed);
    const skippedCount = preview.filter((r) => r.status === "dropped").length;
    if (clean.length === 0) {
      throw new ApiError(CODES.EMPTY, "Semua baris tidak valid dan tidak ada data yang bisa disimpan.");
    }

    let insertedCount = 0;
    let stockAddedCount = 0;
    let totalAddedDus = 0;

    await withUser(ctx.userId, async (tx) => {
      const existing = await tx.select({ id: products.id, name: products.name }).from(products);
      const idByName = new Map(existing.map((p) => [keyOf(p.name), p.id]));

      for (const row of clean) {
        const k = keyOf(row.name);
        const existingId = idByName.get(k);
        if (existingId) {
          if (row.initialStockDus > 0) {
            await tx.insert(stockMovements).values({
              productId: existingId,
              type: "in",
              qtyDus: row.initialStockDus,
              note: "Impor stok",
              createdBy: ctx.userId,
              createdAt: ctx.now,
            });
            stockAddedCount++;
            totalAddedDus += row.initialStockDus;
          }
          continue;
        }

        const categoryId = await findOrCreateCategory(tx, row.category);
        const [created] = await tx
          .insert(products)
          .values({
            name: row.name,
            categoryId,
            pricePerDusRp: row.pricePerDusRp,
            minStockDus: row.minStockDus,
            createdAt: ctx.now,
            updatedAt: ctx.now,
          })
          .returning({ id: products.id });

        idByName.set(k, created.id);
        insertedCount++;

        if (row.initialStockDus > 0) {
          await tx.insert(stockMovements).values({
            productId: created.id,
            type: "initial",
            qtyDus: row.initialStockDus,
            note: "Stok awal (impor)",
            createdBy: ctx.userId,
            createdAt: ctx.now,
          });
          totalAddedDus += row.initialStockDus;
        }
      }
    });

    const parts: string[] = [];
    if (insertedCount > 0) parts.push(`${insertedCount} produk baru ditambahkan`);
    if (stockAddedCount > 0) parts.push(`${stockAddedCount} produk ditambah stoknya`);
    if (skippedCount > 0) parts.push(`${skippedCount} baris di-drop`);

    return {
      entity,
      insertedCount,
      stockAddedCount,
      totalAddedDus,
      skippedCount,
      message: parts.join(", ") || "Impor produk selesai.",
    };
  }

  if (entity === "stores") {
    const { preview, clean } = await preprocessStores(parsed);
    const skippedCount = preview.filter((r) => r.status === "dropped").length;
    if (clean.length === 0) {
      throw new ApiError(CODES.EMPTY, "Semua baris tidak valid dan tidak ada data yang bisa disimpan.");
    }

    await withUser(ctx.userId, async (tx) => {
      for (const row of clean) {
        await tx.insert(stores).values({
          name: row.name,
          type: row.type,
          area: row.area,
          phone: row.phone,
          notes: row.notes,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        });
      }
    });

    return {
      entity,
      insertedCount: clean.length,
      stockAddedCount: 0,
      totalAddedDus: 0,
      skippedCount,
      message: `${clean.length} pelanggan berhasil diimpor${skippedCount > 0 ? `, ${skippedCount} baris di-drop` : ""}.`,
    };
  }

  // entity === "orders"
  const { preview, clean } = await preprocessOrders(ctx, parsed);
  const skippedCount = preview.filter((r) => r.status === "dropped").length;
  if (clean.length === 0) {
    throw new ApiError(CODES.EMPTY, "Semua baris tidak valid dan tidak ada data yang bisa disimpan.");
  }

  // Group clean rows into orders: rows with same `orderRef` share 1 order; rows without `orderRef` are standalone.
  const grouped: {
    customerName: string;
    paymentMethod: PaymentMethod;
    orderDate: string;
    scheduledDeliveryDate: string | null;
    items: { productName: string; qtyDus: number }[];
  }[] = [];
  const groupIndex = new Map<string, number>();

  for (const row of clean) {
    if (row.orderRef) {
      const k = keyOf(row.orderRef);
      const idx = groupIndex.get(k);
      if (idx !== undefined) {
        grouped[idx].items.push({ productName: row.productName, qtyDus: row.qtyDus });
        continue;
      }
      groupIndex.set(k, grouped.length);
    }
    grouped.push({
      customerName: row.customerName,
      paymentMethod: row.paymentMethod,
      orderDate: row.orderDate,
      scheduledDeliveryDate: row.scheduledDeliveryDate,
      items: [{ productName: row.productName, qtyDus: row.qtyDus }],
    });
  }

  await withUser(ctx.userId, async (tx) => {
    const allProds = await tx
      .select({ id: products.id, name: products.name, price: products.pricePerDusRp })
      .from(products);
    const prodByName = new Map(allProds.map((p) => [keyOf(p.name), p]));

    for (const g of grouped) {
      const store = await findOrCreateStore(tx, ctx, g.customerName);
      const resolvedItems = g.items.map((item) => {
        const p = prodByName.get(keyOf(item.productName));
        if (!p) throw new ApiError(CODES.NOT_FOUND, `Produk "${item.productName}" tidak ditemukan.`);
        return { productId: p.id, qtyDus: item.qtyDus, pricePerDusRp: p.price };
      });
      const total = resolvedItems.reduce((sum, i) => sum + i.qtyDus * i.pricePerDusRp, 0);

      const [order] = await tx
        .insert(orders)
        .values({
          storeId: store.id,
          orderDate: g.orderDate,
          scheduledDeliveryDate: g.scheduledDeliveryDate,
          createdBy: ctx.userId,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .returning({ id: orders.id });

      await tx.insert(orderItems).values(
        resolvedItems.map((i) => ({
          orderId: order.id,
          productId: i.productId,
          qtyDus: i.qtyDus,
          pricePerDusRp: i.pricePerDusRp,
        })),
      );

      const [payment] = await tx
        .insert(payments)
        .values({
          orderId: order.id,
          storeId: store.id,
          method: g.paymentMethod,
          amountRp: total,
          createdAt: ctx.now,
        })
        .returning({ id: payments.id });

      if (g.paymentMethod === "cash") {
        await tx.insert(paymentEntries).values({
          paymentId: payment.id,
          amountRp: total,
          paidDate: g.orderDate,
          createdBy: ctx.userId,
          createdAt: ctx.now,
        });
      }
    }
  });

  return {
    entity,
    insertedCount: grouped.length,
    stockAddedCount: 0,
    totalAddedDus: 0,
    skippedCount,
    message: `${grouped.length} pesanan berhasil diimpor${skippedCount > 0 ? `, ${skippedCount} baris di-drop` : ""}.`,
  };
}
