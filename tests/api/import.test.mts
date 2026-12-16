import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import ExcelJS from "exceljs";
import type { ImportPreviewResult } from "@/lib/server/services/import";
import { call, createUser, prepareDatabase, tokenFor } from "./helpers.mts";

/* Integration tests for /api/v1/import/[entity]/{template,preview,commit}. */

await prepareDatabase();

const templateR = await import("@/app/api/v1/import/[entity]/template/route");
const previewR = await import("@/app/api/v1/import/[entity]/preview/route");
const commitR = await import("@/app/api/v1/import/[entity]/commit/route");
const productsR = await import("@/app/api/v1/products/route");
const storesR = await import("@/app/api/v1/stores/route");
const ordersR = await import("@/app/api/v1/orders/route");
const { wipeBusinessData } = await import("@/lib/server/seed");

let token: string;

async function uploadPreview(entity: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const req = new Request(`http://test.local/api/v1/import/${entity}/preview`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
  });
  const res = await previewR.POST(req, { params: Promise.resolve({ entity }) });
  const json = (await res.json()) as { responseCode: string; responseMessage: string; data: ImportPreviewResult };
  return { status: res.status, code: json.responseCode, message: json.responseMessage, data: json.data };
}

describe("Import API (preprocessing + commit)", () => {
  before(async () => {
    await wipeBusinessData();
    const uid = await createUser("import.tester");
    token = await tokenFor(uid);
  });

  after(async () => {
    await wipeBusinessData();
  });

  it("downloads xlsx and csv templates", async () => {
    const req = new Request("http://test.local/api/v1/import/products/template?format=xlsx", {
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await templateR.GET(req, { params: Promise.resolve({ entity: "products" }) });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /spreadsheetml/);
  });

  it("preprocesses products CSV: drops null/negative, warns on duplicate, and commits clean data", async () => {
    // Seed 1 existing product first
    await call(productsR.POST, {
      token,
      body: { name: "Air Mineral 600ml", category: "Air", pricePerDusRp: 35000, initialStockDus: 10, minStockDus: 5 },
    });

    const csv = [
      "nama_produk,kategori,harga_per_dus,stok_awal,stok_minimum",
      "Teh Botol 350ml,Teh,48000,20,5", // valid new
      ",Teh,48000,10,5", // dropped: null nama_produk
      "Susu Kotak,Susu,-15000,10,5", // dropped: negative price
      "Kopi Kaleng,Kopi,50000,-3,5", // dropped: negative stock
      "Air Mineral 600ml,Air,35000,15,5", // warning: existing product -> add stock +15
    ].join("\n");

    const prev = await uploadPreview("products", new File([csv], "stok.csv", { type: "text/csv" }));
    assert.equal(prev.code, "00");
    assert.equal(prev.data.totalRows, 5);
    assert.equal(prev.data.validCount, 1);
    assert.equal(prev.data.warningCount, 1);
    assert.equal(prev.data.droppedCount, 3);
    assert.equal(prev.data.cleanRows.length, 2);

    const committed = await call(commitR.POST, {
      token,
      params: { entity: "products" },
      body: { rows: prev.data.cleanRows },
    });
    assert.equal(committed.code, "00");
    assert.equal(committed.data.insertedCount, 1);
    assert.equal(committed.data.stockAddedCount, 1);

    const listed = await call(productsR.GET, { token });
    const air = listed.data.items.find((p: { name: string }) => p.name === "Air Mineral 600ml");
    const teh = listed.data.items.find((p: { name: string }) => p.name === "Teh Botol 350ml");
    assert.equal(air.stockDus, 25); // 10 + 15
    assert.equal(teh.stockDus, 20);
  });

  it("preprocesses stores CSV: allows empty optional columns, drops null name, invalid phone, and duplicates", async () => {
    const csv = [
      "nama_pelanggan,jenis,area,telepon,catatan",
      "Agen Maju Jaya,agen,Pasar Lama,081234567890,Langganan", // valid
      "Toko Sederhana,,,,", // valid (optional cols empty)
      ",toko,Utara,08123456789,", // dropped: null name
      "Toko Salah HP,toko,Barat,123,", // dropped: bad phone
      "Agen Maju Jaya,agen,Pasar Lama,081234567890,", // dropped: duplicate in file
    ].join("\n");

    const prev = await uploadPreview("stores", new File([csv], "pelanggan.csv", { type: "text/csv" }));
    assert.equal(prev.code, "00");
    assert.equal(prev.data.validCount, 2);
    assert.equal(prev.data.droppedCount, 3);

    const committed = await call(commitR.POST, {
      token,
      params: { entity: "stores" },
      body: { rows: prev.data.cleanRows },
    });
    assert.equal(committed.code, "00");
    assert.equal(committed.data.insertedCount, 2);

    const listed = await call(storesR.GET, { token });
    assert.equal(listed.data.items.length, 2);
  });

  it("preprocesses orders XLSX: groups multi-item orders, drops negative qty and toko+bon", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Pesanan");
    ws.addRow(["kode_pesanan", "nama_pelanggan", "nama_produk", "jumlah_dus", "metode_bayar", "tanggal_pesan", "tanggal_kirim"]);
    ws.addRow(["ORD-1", "Agen Maju Jaya", "Air Mineral 600ml", 4, "bon", "2026-05-01", "2026-05-02"]); // valid
    ws.addRow(["ORD-1", "Agen Maju Jaya", "Teh Botol 350ml", 2, "bon", "2026-05-01", "2026-05-02"]); // valid (same order)
    ws.addRow(["ORD-2", "Toko Sederhana", "Air Mineral 600ml", 3, "bon", "2026-05-01", "2026-05-02"]); // dropped: toko cannot bon
    ws.addRow(["ORD-3", "Toko Sederhana", "Air Mineral 600ml", -5, "cash", "2026-05-01", "2026-05-02"]); // dropped: negative qty
    ws.addRow(["", "Toko Baru Cash", "Teh Botol 350ml", 1, "cash", "2026-05-01", ""]); // warning: new store auto-created

    const buf = await wb.xlsx.writeBuffer();
    const file = new File([buf], "pesanan.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    const prev = await uploadPreview("orders", file);
    assert.equal(prev.code, "00");
    assert.equal(prev.data.validCount, 2);
    assert.equal(prev.data.warningCount, 1);
    assert.equal(prev.data.droppedCount, 2);

    const committed = await call(commitR.POST, {
      token,
      params: { entity: "orders" },
      body: { rows: prev.data.cleanRows },
    });
    assert.equal(committed.code, "00");
    assert.equal(committed.data.insertedCount, 2); // ORD-1 (2 items) + standalone cash order

    const listed = await call(ordersR.GET, { token });
    assert.equal(listed.data.items.length, 2);
    const agenOrder = listed.data.items.find((o: { customerName: string }) => o.customerName === "Agen Maju Jaya");
    assert.equal(agenOrder.items.length, 2);
    assert.equal(agenOrder.totalDus, 6);
  });
});
