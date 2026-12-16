import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, schema, withUser, type Executor, type Tx } from "@/lib/db";
import { ApiError, CODES, notFound } from "../http";
import type { Ctx } from "../route";
import { presignUpload, readUpload, UPLOAD_URL_TTL_SECONDS } from "../storage";
import { addDays, jakartaIso } from "../time";
import { rethrowDuplicate, today } from "./common";
import { normalizePhone, type StoreType } from "./stores";
import type { PaymentMethod } from "./orders";

const { categories, imports, products, productStock, stockMovements, stores, orders, orderItems, payments, paymentEntries } = schema;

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

export interface ImportPreviewResult {
  importId: string;
  entity: ImportEntity;
  fileName: string;
  totalRows: number;
  validCount: number;
  warningCount: number;
  droppedCount: number;
  hasIssues: boolean;
  /** When this exact file was last saved, if ever. */
  previouslyImportedAt: string | null;
  rows: PreviewRow[];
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
/** Postgres integer. */
const MAX_INT = 2_147_483_647;
/** Stock is a sum of movements in a Postgres integer, so one row stays well below it. */
const MAX_QTY = 1_000_000;
const NULL_TOKENS = new Set(["", "null", "n/a", "na", "none", "undefined", "-", "–", "—"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const TODAY = "{today}";
const DELIVERY = "{delivery}";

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
      { key: "tanggal_pesan", header: "tanggal_pesan", required: false, width: 16, note: "Opsional (YYYY-MM-DD, default hari ini)", example: [TODAY, TODAY] },
      { key: "tanggal_kirim", header: "tanggal_kirim", required: false, width: 16, note: "Opsional (YYYY-MM-DD, >= tanggal_pesan)", example: [DELIVERY, DELIVERY] },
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
  orderDate: string,
): Promise<{ body: Uint8Array; contentType: string; fileName: string }> {
  const spec = TEMPLATES[entity];
  const example = (c: TemplateColumn, i: number) => {
    const value = c.example[i] ?? "";
    if (value === TODAY) return orderDate;
    return value === DELIVERY ? addDays(orderDate, 1) : value;
  };
  if (format === "csv") {
    const headerLine = spec.columns.map((c) => c.header).join(",");
    const rowCount = spec.columns[0].example.length;
    const lines = [headerLine];
    for (let i = 0; i < rowCount; i++) {
      lines.push(
        spec.columns
          .map((c) => {
            const val = String(example(c, i));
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
    for (const c of spec.columns) obj[c.key] = example(c, i);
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
    return raw.toISOString().slice(0, 10);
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

interface ParsedCells {
  rowNumber: number;
  cells: string[];
}

/** RFC-4180 CSV parser with automatic delimiter detection (`,` vs `;`). */
function parseCsvMatrix(text: string): ParsedCells[] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const commas = (firstLine.match(/,/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  const delim = semis > commas ? ";" : ",";

  const rows: ParsedCells[] = [];
  let rowNumber = 1;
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
      if (row.some((cell) => cell !== "")) rows.push({ rowNumber, cells: row });
      rowNumber++;
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== "")) rows.push({ rowNumber, cells: row });
  return rows;
}

interface ParsedRow {
  rowNumber: number;
  fields: Record<string, string>;
}

function extensionOf(fileName: string): "csv" | "xlsx" {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext !== "csv" && ext !== "xlsx") throw new ApiError(CODES.FORMAT, "Format file harus .csv atau .xlsx.");
  return ext;
}

async function parseFile(entity: ImportEntity, fileName: string, bytes: Uint8Array<ArrayBuffer>): Promise<ParsedRow[]> {
  if (bytes.byteLength === 0) throw new ApiError(CODES.EMPTY, "File kosong.");

  let matrix: ParsedCells[] = [];
  if (extensionOf(fileName) === "csv") {
    matrix = parseCsvMatrix(new TextDecoder().decode(bytes));
  } else {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(bytes.buffer);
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

/** Values in the file that an existing product keeps its own version of. */
function ignoredValues(
  row: CleanProductRow,
  kept: { category: string; pricePerDusRp: number; minStockDus: number },
  hasMinStock: boolean,
): string[] {
  const rp = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
  const diff: string[] = [];
  if (row.pricePerDusRp !== kept.pricePerDusRp) diff.push(`harga ${rp(row.pricePerDusRp)} (tetap ${rp(kept.pricePerDusRp)})`);
  if (keyOf(row.category) !== keyOf(kept.category)) diff.push(`kategori ${row.category} (tetap ${kept.category})`);
  if (hasMinStock && row.minStockDus !== kept.minStockDus) diff.push(`stok minimum ${row.minStockDus} (tetap ${kept.minStockDus})`);
  return diff.length ? [`Diabaikan dari file: ${diff.join(", ")}`] : [];
}

async function preprocessProducts(db: Executor, rows: ParsedRow[]): Promise<{ preview: PreviewRow[]; clean: CleanProductRow[] }> {
  const existingRows = await db
    .select({
      id: products.id,
      name: products.name,
      category: categories.name,
      pricePerDusRp: products.pricePerDusRp,
      minStockDus: products.minStockDus,
      archived: products.archived,
      stockDus: sql<number>`coalesce(${productStock.stockDus}, 0)`.mapWith(Number),
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(productStock, eq(productStock.productId, products.id));

  const existingByName = new Map(existingRows.map((p) => [keyOf(p.name), p]));
  const firstInFile = new Map<string, CleanProductRow>();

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
    else if (price.value > MAX_INT) reasons.push("harga_per_dus terlalu besar");

    let stockVal = 0;
    if (!initialStock.empty) {
      if (initialStock.value === null) reasons.push("stok_awal bukan angka bulat");
      else if (initialStock.value < 0) reasons.push("stok_awal bernilai minus");
      else if (initialStock.value > MAX_QTY) reasons.push("stok_awal terlalu besar");
      else stockVal = initialStock.value;
    }

    let minVal = 0;
    if (!minStock.empty) {
      if (minStock.value === null) reasons.push("stok_minimum bukan angka bulat");
      else if (minStock.value < 0) reasons.push("stok_minimum bernilai minus");
      else if (minStock.value > MAX_QTY) reasons.push("stok_minimum terlalu besar");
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
    const row: CleanProductRow = { rowNumber, name: existing?.name ?? name, category, pricePerDusRp: price.value!, initialStockDus: stockVal, minStockDus: minVal };
    if (existing?.archived) {
      preview.push({ rowNumber, status: "dropped", reasons: [`Produk "${existing.name}" sedang diarsipkan`], raw: fields, summary: existing.name });
      continue;
    }
    const earlier = firstInFile.get(k);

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
        reasons: [`Produk sudah ada (stok saat ini ${existing.stockDus} dus) — stok akan ditambah +${stockVal} dus`, ...ignoredValues(row, existing, !minStock.empty)],
        raw: fields,
        summary: `${existing.name} (+${stockVal} dus)`,
      });
      clean.push(row);
      continue;
    }

    if (earlier) {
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
        reasons: [`Nama produk dobel di file — stok +${stockVal} dus akan digabung ke baris sebelumnya`, ...ignoredValues(row, earlier, !minStock.empty)],
        raw: fields,
        summary: `${name} (+${stockVal} dus)`,
      });
      clean.push(row);
      continue;
    }

    firstInFile.set(k, row);
    preview.push({
      rowNumber,
      status: "valid",
      reasons: [],
      raw: fields,
      summary: `${name} · ${category} · Rp${price.value!.toLocaleString("id-ID")} · ${stockVal} dus`,
    });
    clean.push(row);
  }

  return { preview, clean };
}

async function preprocessStores(db: Executor, rows: ParsedRow[]): Promise<{ preview: PreviewRow[]; clean: CleanStoreRow[] }> {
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

async function preprocessOrders(db: Executor, ctx: Ctx, rows: ParsedRow[]): Promise<{ preview: PreviewRow[]; clean: CleanOrderRow[] }> {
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

  const badRefs = new Set<string>();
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
    else if (qty.value > MAX_QTY) reasons.push("jumlah_dus terlalu besar");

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
    } else if (scheduledDeliveryDate && scheduledDeliveryDate < defaultOrderDate) {
      reasons.push("tanggal_kirim sudah lewat (hanya pesanan baru yang bisa diimpor)");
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
        if (existingGroup.scheduledDeliveryDate !== scheduledDeliveryDate) {
          reasons.push(`kode_pesanan "${orderRef}" punya tanggal_kirim berbeda dari baris sebelumnya`);
        }
        if (existingGroup.products.has(pKey)) {
          reasons.push(`Produk "${prod!.name}" muncul dua kali di kode_pesanan "${orderRef}"`);
        }
      }
    }

    if (reasons.length > 0) {
      if (orderRef) badRefs.add(keyOf(orderRef));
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

  // An order is all or nothing: one bad item drops every row that shares its code.
  const incomplete = new Map(clean.filter((r) => r.orderRef && badRefs.has(keyOf(r.orderRef))).map((r) => [r.rowNumber, r.orderRef]));
  return {
    preview: preview.map((r) =>
      incomplete.has(r.rowNumber)
        ? { ...r, status: "dropped" as const, reasons: [`Baris lain di kode_pesanan "${incomplete.get(r.rowNumber)}" bermasalah, jadi seluruh pesanan di-drop`] }
        : r,
    ),
    clean: clean.filter((r) => !incomplete.has(r.rowNumber)),
  };
}

/* --------------------------------------------------------------- saving */

type SaveResult = Pick<ImportCommitResult, "insertedCount" | "stockAddedCount" | "totalAddedDus">;

async function saveProducts(tx: Tx, ctx: Ctx, rows: CleanProductRow[]): Promise<SaveResult> {
  const existing = await tx.select({ id: products.id, name: products.name }).from(products);
  const idByName = new Map(existing.map((p) => [keyOf(p.name), p.id]));
  const created = rows.filter((row) => {
    if (idByName.has(keyOf(row.name))) return false;
    idByName.set(keyOf(row.name), crypto.randomUUID());
    return true;
  });

  if (created.length) {
    const names = new Map(created.map((r) => [keyOf(r.category), r.category]));
    await tx.insert(categories).values([...names.values()].map((name) => ({ name }))).onConflictDoNothing();
    const categoryIds = new Map(
      (await tx.select({ id: categories.id, name: categories.name }).from(categories)).map((c) => [keyOf(c.name), c.id]),
    );
    await tx.insert(products).values(
      created.map((r) => ({
        id: idByName.get(keyOf(r.name))!,
        name: r.name,
        categoryId: categoryIds.get(keyOf(r.category))!,
        pricePerDusRp: r.pricePerDusRp,
        minStockDus: r.minStockDus,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })),
    );
  }

  const isNew = new Set(created);
  const moves = rows.filter((r) => r.initialStockDus > 0);
  if (moves.length) {
    await tx.insert(stockMovements).values(
      moves.map((r) => ({
        productId: idByName.get(keyOf(r.name))!,
        type: isNew.has(r) ? ("initial" as const) : ("in" as const),
        qtyDus: r.initialStockDus,
        note: isNew.has(r) ? "Stok awal (impor)" : "Impor stok",
        createdBy: ctx.userId,
        createdAt: ctx.now,
      })),
    );
  }
  return {
    insertedCount: created.length,
    stockAddedCount: moves.filter((r) => !isNew.has(r)).length,
    totalAddedDus: moves.reduce((s, r) => s + r.initialStockDus, 0),
  };
}

async function saveStores(tx: Tx, ctx: Ctx, rows: CleanStoreRow[]): Promise<SaveResult> {
  await tx.insert(stores).values(
    rows.map((r) => ({ name: r.name, type: r.type, area: r.area, phone: r.phone, notes: r.notes, createdAt: ctx.now, updatedAt: ctx.now })),
  );
  return { insertedCount: rows.length, stockAddedCount: 0, totalAddedDus: 0 };
}

async function saveOrders(tx: Tx, ctx: Ctx, rows: CleanOrderRow[]): Promise<SaveResult> {
  const groups = new Map<string, CleanOrderRow[]>();
  for (const row of rows) {
    const key = row.orderRef ? `ref:${keyOf(row.orderRef)}` : `row:${row.rowNumber}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const storeIds = async () => new Map((await tx.select({ id: stores.id, name: stores.name }).from(stores)).map((s) => [keyOf(s.name), s.id]));
  let storeByName = await storeIds();
  const newStores = new Map(rows.filter((r) => !storeByName.has(keyOf(r.customerName))).map((r) => [keyOf(r.customerName), r.customerName]));
  if (newStores.size) {
    await tx.insert(stores).values([...newStores.values()].map((name) => ({ name, createdAt: ctx.now, updatedAt: ctx.now }))).onConflictDoNothing();
    storeByName = await storeIds();
  }
  const productByName = new Map(
    (await tx.select({ id: products.id, name: products.name, price: products.pricePerDusRp }).from(products)).map((p) => [keyOf(p.name), p]),
  );

  const bills = [...groups.values()].map((items) => {
    const lines = items.map((i) => {
      const p = productByName.get(keyOf(i.productName))!;
      return { productId: p.id, qtyDus: i.qtyDus, pricePerDusRp: p.price };
    });
    return {
      ...items[0],
      orderId: crypto.randomUUID(),
      paymentId: crypto.randomUUID(),
      storeId: storeByName.get(keyOf(items[0].customerName))!,
      lines,
      totalRp: lines.reduce((s, l) => s + l.qtyDus * l.pricePerDusRp, 0),
    };
  });

  await tx.insert(orders).values(
    bills.map((b) => ({
      id: b.orderId,
      storeId: b.storeId,
      orderDate: b.orderDate,
      scheduledDeliveryDate: b.scheduledDeliveryDate,
      createdBy: ctx.userId,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    })),
  );
  await tx.insert(orderItems).values(bills.flatMap((b) => b.lines.map((l) => ({ orderId: b.orderId, ...l }))));
  await tx.insert(payments).values(
    bills.map((b) => ({ id: b.paymentId, orderId: b.orderId, storeId: b.storeId, method: b.paymentMethod, amountRp: b.totalRp, createdAt: ctx.now })),
  );
  const cash = bills.filter((b) => b.paymentMethod === "cash");
  if (cash.length) {
    await tx.insert(paymentEntries).values(
      cash.map((b) => ({ paymentId: b.paymentId, amountRp: b.totalRp, paidDate: b.orderDate, createdBy: ctx.userId, createdAt: ctx.now })),
    );
  }
  return { insertedCount: bills.length, stockAddedCount: 0, totalAddedDus: 0 };
}

/* --------------------------------------------------------- public service */

export function requireOwner(user: { role: string }) {
  if (user.role !== "owner") throw new ApiError(CODES.FORBIDDEN, "Hanya owner yang boleh mengunggah data.");
}

const keyFor = (entity: ImportEntity, id: string, fileName: string) => `imports/${entity}/${id}.${extensionOf(fileName)}`;

/** Step 1: register the file and hand the browser a link to put it in R2. */
export async function startImport(ctx: Ctx, entity: ImportEntity, file: { fileName: string; sizeBytes: number }) {
  if (file.sizeBytes === 0) throw new ApiError(CODES.EMPTY, "File kosong.");
  if (file.sizeBytes > MAX_FILE_BYTES) throw new ApiError(CODES.FORMAT, "Ukuran file maksimal 5 MB.");
  const importId = crypto.randomUUID();
  const uploadUrl = await presignUpload(keyFor(entity, importId, file.fileName));
  await getDb().insert(imports).values({ id: importId, entity, fileName: file.fileName, createdBy: ctx.userId, createdAt: ctx.now });
  return { importId, uploadUrl, expiresAt: jakartaIso(new Date(ctx.now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000)) };
}

const alreadySaved = () => new ApiError(CODES.DUPLICATE, "File ini sudah disimpan. Unggah lagi untuk mengimpor file lain.");

async function loadImport(entity: ImportEntity, importId: string) {
  const [row] = await getDb().select().from(imports).where(and(eq(imports.id, importId), eq(imports.entity, entity)));
  if (!row) throw notFound("Unggahan");
  if (row.status === "committed") throw alreadySaved();
  const bytes = await readUpload(keyFor(entity, importId, row.fileName), MAX_FILE_BYTES);
  if (!bytes) throw notFound("File unggahan");
  return { row, fileHash: createHash("sha256").update(bytes).digest("hex"), parsed: await parseFile(entity, row.fileName, bytes) };
}

/** Step 2: check every row. Saves nothing but the import's own status. */
export async function previewImport(ctx: Ctx, entity: ImportEntity, importId: string): Promise<ImportPreviewResult> {
  const { row, fileHash, parsed } = await loadImport(entity, importId);
  const db = getDb();
  const { preview } =
    entity === "products"
      ? await preprocessProducts(db, parsed)
      : entity === "stores"
        ? await preprocessStores(db, parsed)
        : await preprocessOrders(db, ctx, parsed);
  const [earlier] = await db
    .select({ committedAt: imports.committedAt })
    .from(imports)
    .where(and(eq(imports.entity, entity), eq(imports.fileHash, fileHash), eq(imports.status, "committed")))
    .orderBy(desc(imports.committedAt))
    .limit(1);
  const updated = await db
    .update(imports)
    .set({ fileHash, status: "previewed" })
    .where(and(eq(imports.id, importId), sql`${imports.status} <> 'committed'`))
    .returning({ id: imports.id });
  if (!updated.length) throw alreadySaved();

  const countOf = (status: PreviewRowStatus) => preview.filter((r) => r.status === status).length;
  const warningCount = countOf("warning");
  const droppedCount = countOf("dropped");
  return {
    importId,
    entity,
    fileName: row.fileName,
    totalRows: preview.length,
    validCount: countOf("valid"),
    warningCount,
    droppedCount,
    hasIssues: warningCount > 0 || droppedCount > 0,
    previouslyImportedAt: jakartaIso(earlier?.committedAt),
    rows: preview,
  };
}

/** Step 3: read the same file again, re-check it and save it, once. */
export async function commitImport(ctx: Ctx, entity: ImportEntity, importId: string): Promise<ImportCommitResult> {
  const { fileHash, parsed } = await loadImport(entity, importId);
  try {
    return await withUser(ctx.userId, async (tx) => {
      const [locked] = await tx.select().from(imports).where(eq(imports.id, importId)).for("update");
      if (locked.status === "committed") throw alreadySaved();
      if (locked.status !== "previewed" || locked.fileHash !== fileHash) {
        throw new ApiError(CODES.FORMAT, "File berubah atau belum diperiksa. Unggah ulang file Anda.");
      }

      const save = async <R>(checked: { preview: PreviewRow[]; clean: R[] }, run: (rows: R[]) => Promise<SaveResult>) => {
        if (!checked.clean.length) throw new ApiError(CODES.EMPTY, "Semua baris tidak valid dan tidak ada data yang bisa disimpan.");
        return { ...(await run(checked.clean)), skippedCount: checked.preview.filter((r) => r.status === "dropped").length };
      };
      const result =
        entity === "products"
          ? await save(await preprocessProducts(tx, parsed), (rows) => saveProducts(tx, ctx, rows))
          : entity === "stores"
            ? await save(await preprocessStores(tx, parsed), (rows) => saveStores(tx, ctx, rows))
            : await save(await preprocessOrders(tx, ctx, parsed), (rows) => saveOrders(tx, ctx, rows));

      await tx.update(imports).set({ status: "committed", committedAt: ctx.now, result }).where(eq(imports.id, importId));
      return { entity, ...result, message: summaryMessage(entity, result) };
    });
  } catch (err) {
    rethrowDuplicate(err, {
      products_name_key: "Ada nama produk yang baru saja ditambahkan. Unggah ulang file Anda.",
      stores_name_key: "Ada nama pelanggan yang baru saja ditambahkan. Unggah ulang file Anda.",
    });
  }
}

function summaryMessage(entity: ImportEntity, r: SaveResult & { skippedCount: number }): string {
  const parts: string[] = [];
  const noun = { products: "produk baru ditambahkan", stores: "pelanggan berhasil diimpor", orders: "pesanan berhasil diimpor" }[entity];
  if (r.insertedCount) parts.push(`${r.insertedCount} ${noun}`);
  if (r.stockAddedCount) parts.push(`${r.stockAddedCount} produk ditambah stoknya`);
  if (r.skippedCount) parts.push(`${r.skippedCount} baris di-drop`);
  return `${parts.join(", ")}.`;
}
