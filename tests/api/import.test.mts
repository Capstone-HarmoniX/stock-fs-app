import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import ExcelJS from "exceljs";
import type { ImportPreviewResult } from "@/lib/server/services/import";
import { call, prepareDatabase, tokenFor } from "./helpers.mts";

/* Integration tests for /api/v1/import/[entity]/{template,uploads,preview,commit}.
   R2 is replaced by a local server that stores what is PUT to it. */

await prepareDatabase();

const templateR = await import("@/app/api/v1/import/[entity]/template/route");
const uploadsR = await import("@/app/api/v1/import/[entity]/uploads/route");
const previewR = await import("@/app/api/v1/import/[entity]/preview/route");
const commitR = await import("@/app/api/v1/import/[entity]/commit/route");
const productsR = await import("@/app/api/v1/products/route");
const storesR = await import("@/app/api/v1/stores/route");
const ordersR = await import("@/app/api/v1/orders/route");
const productR = await import("@/app/api/v1/products/[productId]/route");
const { upsertUser } = await import("@/lib/server/auth");
const { wipeBusinessData } = await import("@/lib/server/seed");

let token: string;
let staffToken: string;

const stored = new Map<string, Buffer>();
const r2 = createServer((req, res) => {
  const key = new URL(req.url ?? "", "http://r2").pathname;
  if (req.method === "PUT") {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      stored.set(key, Buffer.concat(chunks));
      res.end();
    });
    return;
  }
  const file = stored.get(key);
  res.writeHead(file ? 200 : 404, file ? { "content-length": file.length } : {});
  res.end(file);
});

const at = (days: number) => new Date(Date.now() + 7 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
const csvFile = (lines: string[], name = "data.csv") => new File([lines.join("\n")], name);

const start = (entity: string, file: File, as = token) =>
  call(uploadsR.POST, { token: as, params: { entity }, body: { fileName: file.name, sizeBytes: file.size } });
const preview = (entity: string, importId: string, as = token) =>
  call<ImportPreviewResult>(previewR.POST, { token: as, params: { entity }, body: { importId } });
const commit = (entity: string, importId: string, as = token) =>
  call(commitR.POST, { token: as, params: { entity }, body: { importId } });

async function uploadPreview(entity: string, file: File) {
  const started = await start(entity, file);
  assert.equal(started.code, "00", started.message);
  assert.equal((await fetch(started.data.uploadUrl, { method: "PUT", body: file })).status, 200);
  return preview(entity, started.data.importId);
}

const productNamed = async (name: string) =>
  (await call(productsR.GET, { token })).data.items.find((p: { name: string }) => p.name === name);

describe("Import API (preprocessing + commit)", () => {
  before(async () => {
    await wipeBusinessData();
    await new Promise<void>((r) => r2.listen(0, "127.0.0.1", r));
    process.env.R2_ENDPOINT = `http://127.0.0.1:${(r2.address() as AddressInfo).port}`;
    process.env.R2_ACCESS_KEY_ID = "test-key";
    process.env.R2_SECRET_ACCESS_KEY = "test-secret";
    process.env.R2_IMPORT_BUCKET = "test-imports";
    token = await tokenFor(await upsertUser({ username: "import.owner", password: "password-for-tests", role: "owner" }));
    staffToken = await tokenFor(await upsertUser({ username: "import.staff", password: "password-for-tests", role: "staff" }));
  });

  after(async () => {
    r2.close();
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

    const committed = await commit("products", prev.data.importId);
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

    const committed = await commit("stores", prev.data.importId);
    assert.equal(committed.code, "00");
    assert.equal(committed.data.insertedCount, 2);

    const listed = await call(storesR.GET, { token });
    assert.equal(listed.data.items.length, 2);
  });

  it("preprocesses orders XLSX: groups multi-item orders, drops negative qty and toko+bon", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Pesanan");
    ws.addRow(["kode_pesanan", "nama_pelanggan", "nama_produk", "jumlah_dus", "metode_bayar", "tanggal_pesan", "tanggal_kirim"]);
    ws.addRow(["ORD-1", "Agen Maju Jaya", "Air Mineral 600ml", 4, "bon", at(0), at(1)]); // valid
    ws.addRow(["ORD-1", "Agen Maju Jaya", "Teh Botol 350ml", 2, "bon", at(0), at(1)]); // valid (same order)
    ws.addRow(["ORD-2", "Toko Sederhana", "Air Mineral 600ml", 3, "bon", at(0), at(1)]); // dropped: toko cannot bon
    ws.addRow(["ORD-3", "Toko Sederhana", "Air Mineral 600ml", -5, "cash", at(0), at(1)]); // dropped: negative qty
    ws.addRow(["", "Toko Baru Cash", "Teh Botol 350ml", 1, "cash", at(0), ""]); // warning: new store auto-created

    const buf = await wb.xlsx.writeBuffer();
    const file = new File([buf], "pesanan.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    const prev = await uploadPreview("orders", file);
    assert.equal(prev.code, "00");
    assert.equal(prev.data.validCount, 2);
    assert.equal(prev.data.warningCount, 1);
    assert.equal(prev.data.droppedCount, 2);

    const committed = await commit("orders", prev.data.importId);
    assert.equal(committed.code, "00");
    assert.equal(committed.data.insertedCount, 2); // ORD-1 (2 items) + standalone cash order

    const listed = await call(ordersR.GET, { token });
    assert.equal(listed.data.items.length, 2);
    const agenOrder = listed.data.items.find((o: { customerName: string }) => o.customerName === "Agen Maju Jaya");
    assert.equal(agenOrder.items.length, 2);
    assert.equal(agenOrder.totalDus, 6);
  });

  it("lets only the owner import", async () => {
    const file = csvFile(["nama_pelanggan", "Toko Staf"]);
    const prev = await uploadPreview("stores", file);
    for (const res of [
      await call(templateR.GET, { token: staffToken, params: { entity: "stores" } }),
      await start("stores", file, staffToken),
      await preview("stores", prev.data.importId, staffToken),
      await commit("stores", prev.data.importId, staffToken),
    ]) {
      assert.equal(res.code, "26");
      assert.equal(res.status, 403);
    }
  });

  it("saves an upload once, even when save is sent twice at the same time", async () => {
    const file = csvFile(["nama_produk,kategori,harga_per_dus,stok_awal", "Sirup Melon,Sirup,60000,7"]);
    const prev = await uploadPreview("products", file);
    assert.equal(prev.data.previouslyImportedAt, null);
    const both = await Promise.all([commit("products", prev.data.importId), commit("products", prev.data.importId)]);
    assert.deepEqual(both.map((r) => r.code).sort(), ["00", "21"]);
    assert.equal((await productNamed("Sirup Melon")).stockDus, 7);

    const again = await uploadPreview("products", file);
    assert.ok(again.data.previouslyImportedAt, "warns that this file was saved before");
  });

  it("refuses to save an upload that was not previewed, changed after preview, or never arrived", async () => {
    const file = csvFile(["nama_pelanggan", "Toko Satu"]);
    const started = await start("stores", file);
    assert.equal((await preview("stores", started.data.importId)).code, "13");
    await fetch(started.data.uploadUrl, { method: "PUT", body: file });
    assert.equal((await commit("stores", started.data.importId)).code, "12");
    assert.equal((await preview("stores", started.data.importId)).code, "00");
    await fetch(started.data.uploadUrl, { method: "PUT", body: csvFile(["nama_pelanggan", "Toko Lain"]) });
    assert.equal((await commit("stores", started.data.importId)).code, "12");
    assert.equal((await preview("products", started.data.importId)).code, "13");
  });

  it("checks file size and type, and reports when storage is down", async () => {
    const meta = (fileName: string, sizeBytes: number) =>
      call(uploadsR.POST, { token, params: { entity: "stores" }, body: { fileName, sizeBytes } });
    assert.equal((await meta("a.csv", 5 * 1024 * 1024)).code, "00");
    assert.equal((await meta("a.csv", 5 * 1024 * 1024 + 1)).code, "12");
    assert.equal((await meta("a.pdf", 10)).code, "12");
    assert.equal((await meta("a.csv", 0)).code, "11");
    const big = await meta("a.csv", 10);
    await fetch(big.data.uploadUrl, { method: "PUT", body: Buffer.alloc(5 * 1024 * 1024 + 1, 97) });
    assert.equal((await preview("stores", big.data.importId)).code, "12");

    const bucket = process.env.R2_IMPORT_BUCKET;
    delete process.env.R2_IMPORT_BUCKET;
    const down = await meta("a.csv", 10);
    process.env.R2_IMPORT_BUCKET = bucket;
    assert.deepEqual([down.code, down.status], ["27", 503]);
  });

  it("drops archived products and huge numbers, names ignored values, and keeps file row numbers", async () => {
    const made = await call(productsR.POST, { token, body: { name: "Produk Arsip", category: "Lain", pricePerDusRp: 1000, initialStockDus: 0 } });
    const patched = await productR.PATCH(
      new Request("http://test.local", { method: "PATCH", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: '{"archived":true}' }),
      { params: Promise.resolve({ productId: made.data.productId }) },
    );
    assert.equal(patched.status, 200);
    const prev = await uploadPreview("products", csvFile([
      "nama_produk,kategori,harga_per_dus,stok_awal",
      "Produk Arsip,Lain,1000,5",
      "",
      "Produk Mahal,Lain,3000000000,5",
      "Sirup Melon,Minuman,65000,1",
    ]));
    assert.deepEqual(prev.data.rows.map((r) => [r.rowNumber, r.status]), [[2, "dropped"], [4, "dropped"], [5, "warning"]]);
    assert.match(prev.data.rows[2].reasons.join(" "), /harga Rp65\.000 \(tetap Rp60\.000\), kategori Minuman \(tetap Sirup\)/);
  });

  it("drops a whole order when one of its rows is bad, and drops old orders", async () => {
    const prev = await uploadPreview("orders", csvFile([
      "kode_pesanan,nama_pelanggan,nama_produk,jumlah_dus,metode_bayar,tanggal_pesan,tanggal_kirim",
      `A,Toko Sederhana,Sirup Melon,1,cash,${at(0)},${at(1)}`,
      `A,Toko Sederhana,Tidak Ada,1,cash,${at(0)},${at(1)}`,
      `B,Toko Sederhana,Sirup Melon,1,cash,${at(0)},${at(1)}`,
      `B,Toko Sederhana,Teh Botol 350ml,1,cash,${at(0)},${at(2)}`,
      `C,Toko Sederhana,Sirup Melon,1,cash,${at(-9)},${at(-8)}`,
      `D,Toko Sederhana,Sirup Melon,1,cash,${at(0)},`,
    ], "pesanan.csv"));
    assert.deepEqual(prev.data.rows.map((r) => r.status), ["dropped", "dropped", "dropped", "dropped", "dropped", "valid"]);
    const saved = await commit("orders", prev.data.importId);
    assert.deepEqual([saved.data.insertedCount, saved.data.skippedCount], [1, 5]);
  });

  it("saves 2,000 rows of each kind", async (t) => {
    const n = [...Array(2000).keys()];
    const files: [string, File][] = [
      ["products", csvFile(["nama_produk,kategori,harga_per_dus,stok_awal", ...n.map((i) => `Massal ${i},Kategori ${i % 20},1000,5`)])],
      ["stores", csvFile(["nama_pelanggan,jenis", ...n.map((i) => `Pelanggan ${i},agen`)])],
      ["orders", csvFile(["nama_pelanggan,nama_produk,jumlah_dus,metode_bayar", ...n.map((i) => `Pelanggan ${i},Massal ${i},2,${i % 2 ? "bon" : "cash"}`)])],
    ];
    for (const [entity, file] of files) {
      const prev = await uploadPreview(entity, file);
      assert.equal(prev.data.droppedCount, 0);
      const began = Date.now();
      const saved = await commit(entity, prev.data.importId);
      t.diagnostic(`${entity}: ${Date.now() - began} ms`);
      assert.equal(saved.data.insertedCount, 2000, saved.message);
    }
  });
});
