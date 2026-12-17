import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { aiOk, call, createUser, prepareDatabase, startFakeAi, tokenFor } from "./helpers.mts";

/* End-to-end through the route handlers (docs/API_CONTRACT.md). Tests run in
   order and share state: products → stock → orders → payments → reports. */

await prepareDatabase();

const me = await import("@/app/api/v1/auth/me/route");
const loginR = await import("@/app/api/v1/auth/login/route");
const refreshR = await import("@/app/api/v1/auth/refresh/route");
const reverseR = await import("@/app/api/v1/orders/[orderId]/payments/reverse/route");
const categories = await import("@/app/api/v1/categories/route");
const products = await import("@/app/api/v1/products/route");
const product = await import("@/app/api/v1/products/[productId]/route");
const stockInR = await import("@/app/api/v1/stock/in/route");
const stockOutR = await import("@/app/api/v1/stock/out/route");
const adjustR = await import("@/app/api/v1/stock/adjust/route");
const movements = await import("@/app/api/v1/stock/movements/route");
const stores = await import("@/app/api/v1/stores/route");
const store = await import("@/app/api/v1/stores/[storeId]/route");
const storePay = await import("@/app/api/v1/stores/[storeId]/payments/route");
const orders = await import("@/app/api/v1/orders/route");
const order = await import("@/app/api/v1/orders/[orderId]/route");
const cancel = await import("@/app/api/v1/orders/[orderId]/cancel/route");
const revert = await import("@/app/api/v1/orders/[orderId]/revert-delivery/route");
const reopen = await import("@/app/api/v1/orders/[orderId]/reopen/route");
const deliver = await import("@/app/api/v1/orders/[orderId]/deliver/route");
const shortages = await import("@/app/api/v1/orders/[orderId]/shortages/route");
const payFull = await import("@/app/api/v1/orders/[orderId]/payment/route");
const payPart = await import("@/app/api/v1/orders/[orderId]/payments/route");
const receivables = await import("@/app/api/v1/receivables/route");
const byStore = await import("@/app/api/v1/receivables/by-store/route");
const dashboard = await import("@/app/api/v1/dashboard/summary/route");
const predictions = await import("@/app/api/v1/predictions/stock/route");
const chat = await import("@/app/api/v1/chat/route");
const chatHistory = await import("@/app/api/v1/chat/history/route");
const chatSessions = await import("@/app/api/v1/chat/sessions/route");
const audit = await import("@/app/api/v1/audit-log/route");
const { wipeBusinessData, runSeed } = await import("@/lib/server/seed");
const { getDb, schema } = await import("@/lib/db");

let token: string;
let ownerId: string;

before(async () => {
  await wipeBusinessData();
  ownerId = await createUser("owner");
  token = await tokenFor(ownerId);
});

after(async () => {
  // Close the pool so the test process can exit.
  await (getDb() as unknown as { $client: { end: () => Promise<void> } }).$client.end();
});

describe("auth & envelope", () => {
  it("rejects a missing, malformed or expired token with code 18", async () => {
    for (const t of [null, "not-a-jwt", await tokenFor(ownerId, "-1m")]) {
      const r = await call(me.GET, { token: t });
      assert.equal(r.status, 401);
      assert.equal(r.code, "18");
      assert.equal(r.data, null);
    }
  });

  it("rejects a token for a user without a profile", async () => {
    const r = await call(me.GET, { token: await tokenFor(crypto.randomUUID()) });
    assert.equal(r.code, "18");
  });

  it("logs in with the hashed password and rejects a wrong one", async () => {
    const bad = await call(loginR.POST, { body: { username: "owner", password: "wrong-password" } });
    assert.equal(bad.code, "17");
    const unknown = await call(loginR.POST, { body: { username: "nobody", password: "password-for-tests" } });
    assert.equal(unknown.code, "17");
    const good = await call(loginR.POST, { body: { username: "OWNER", password: "password-for-tests" } });
    assert.equal(good.code, "00");
    assert.equal(good.data.user.userId, ownerId);
    const who = await call(me.GET, { token: good.data.token });
    assert.equal(who.code, "00");
  });

  it("refreshes only with a refresh token", async () => {
    const login = await call(loginR.POST, { body: { username: "owner", password: "password-for-tests" } });
    const ok = await call(refreshR.POST, { body: { refreshToken: login.data.refreshToken } });
    assert.equal(ok.code, "00");
    const asAccess = await call(refreshR.POST, { body: { refreshToken: login.data.token } });
    assert.equal(asAccess.code, "18");
    const asBearer = await call(me.GET, { token: login.data.refreshToken });
    assert.equal(asBearer.code, "18");
  });

  it("returns the current user", async () => {
    const r = await call(me.GET, { token });
    assert.equal(r.code, "00");
    assert.deepEqual(r.data, { userId: ownerId, username: "owner", name: "owner", role: "owner" });
  });

  it("answers 415 for a non-JSON body", async () => {
    const r = await call(products.POST, { token, body: "name=x", contentType: "text/plain" });
    assert.equal(r.status, 415);
  });
});

const ids: Record<string, string> = {};

describe("products & categories", () => {
  it("adds a product and creates its category by name", async () => {
    const r = await call(products.POST, {
      token,
      body: { name: "Air Mineral Gelas 240 ml", category: "Air Mineral", initialStockDus: 50, minStockDus: 10, pricePerDusRp: 30000 },
    });
    assert.equal(r.code, "00", r.message);
    assert.equal(r.message, "Produk berhasil ditambahkan.");
    assert.equal(r.data.stockDus, 50);
    ids.water = r.data.productId;

    const t = await call(products.POST, { token, body: { name: "Teh Gelas", category: "teh", initialStockDus: 8, minStockDus: 10, pricePerDusRp: 45000 } });
    ids.tea = t.data.productId;
    const c = await call(categories.GET, { token });
    assert.deepEqual(c.data.items.map((x: { name: string }) => x.name).sort(), ["Air Mineral", "teh"]);
  });

  it("validates with codes 11 / 12 / 21", async () => {
    let r = await call(products.POST, { token, body: { category: "Teh", initialStockDus: 1, pricePerDusRp: 1 } });
    assert.deepEqual([r.status, r.code, r.message], [400, "11", "name tidak boleh kosong."]);
    r = await call(products.POST, { token, body: { name: "X", category: "Teh", initialStockDus: -1, pricePerDusRp: 1 } });
    assert.deepEqual([r.code, r.message], ["12", "Format initialStockDus tidak valid."]);
    r = await call(products.POST, { token, body: { name: "X", category: "Teh", initialStockDus: 1.5, pricePerDusRp: 1 } });
    assert.equal(r.code, "12");
    r = await call(products.POST, { token, body: { name: " AIR MINERAL GELAS 240 ML ", category: "Teh", initialStockDus: 0, pricePerDusRp: 1 } });
    assert.deepEqual([r.status, r.code], [409, "21"]);
  });

  it("lists with v1.2 fields, pagination and filters", async () => {
    const r = await call(products.GET, { token, query: { limit: 1 } });
    assert.equal(r.code, "00");
    assert.deepEqual([r.data.page, r.data.limit, r.data.total, r.data.items.length], [1, 1, 2, 1]);
    const item = r.data.items[0];
    for (const k of ["productId", "name", "category", "unit", "stockDus", "minStockDus", "pricePerDusRp", "lowStock"]) assert.ok(k in item, k);
    assert.equal(item.unit, "dus");
    const tea = (await call(product.GET, { token, params: { productId: ids.tea } })).data;
    assert.equal(tea.stockStatus, "menipis");

    const low = await call(products.GET, { token, query: { lowStock: true } });
    assert.deepEqual(low.data.items.map((p: { productId: string }) => p.productId), [ids.tea]);
    const byCat = await call(products.GET, { token, query: { category: "AIR MINERAL" } });
    assert.equal(byCat.data.total, 1);
    const bad = await call(products.GET, { token, query: { limit: 101 } });
    assert.equal(bad.code, "12");
  });

  it("edits a product and records the change in the audit log", async () => {
    const r = await call(product.PATCH, { token, params: { productId: ids.water }, body: { pricePerDusRp: 32000 } });
    assert.equal(r.code, "00", r.message);
    assert.equal(r.data.pricePerDusRp, 32000);
    assert.equal(r.data.updatedBy.userId, ownerId);

    const log = await call(audit.GET, { token, query: { entity: "product", entityId: ids.water } });
    assert.deepEqual(log.data.items.map((x: { action: string }) => x.action), ["update", "create"]);
    assert.deepEqual(log.data.items[0].changes, { pricePerDusRp: { from: 30000, to: 32000 } });
    assert.equal(log.data.items[0].changedBy.userId, ownerId);
  });

  it("treats unknown or non-UUID ids as not found (13)", async () => {
    assert.equal((await call(product.GET, { token, params: { productId: "P001" } })).code, "13");
    assert.equal((await call(product.GET, { token, params: { productId: crypto.randomUUID() } })).status, 404);
  });
});

describe("stock", () => {
  it("in / out update stock and refuse going below zero", async () => {
    let r = await call(stockInR.POST, { token, body: { productId: ids.water, qtyDus: 10, note: "Restock mingguan" } });
    assert.deepEqual([r.code, r.data.stockDus], ["00", 60]);
    r = await call(stockOutR.POST, { token, body: { productId: ids.water, qtyDus: 5, note: "Barang rusak" } });
    assert.deepEqual([r.code, r.data.stockDus], ["00", 55]);
    r = await call(stockOutR.POST, { token, body: { productId: ids.water, qtyDus: 70 } });
    assert.deepEqual([r.status, r.code], [409, "14"]);
    assert.equal(r.message, "Stok tidak mencukupi untuk Air Mineral Gelas 240 ml (tersedia 55 dus, diminta 70 dus).");
    r = await call(stockInR.POST, { token, body: { productId: ids.water, qtyDus: 0 } });
    assert.equal(r.code, "12");
  });

  it("recount writes the difference, or 23 when nothing changed", async () => {
    let r = await call(adjustR.POST, { token, body: { productId: ids.water, countedDus: 53 } });
    assert.deepEqual([r.code, r.data.stockDus, r.data.diffDus], ["00", 53, -2]);
    r = await call(adjustR.POST, { token, body: { productId: ids.water, countedDus: 53 } });
    assert.equal(r.code, "23");
  });

  it("history maps the ledger to in/out with unsigned qty", async () => {
    const r = await call(movements.GET, { token, query: { productId: ids.water } });
    assert.deepEqual(
      r.data.items.map((m: { type: string; source: string; qtyDus: number }) => [m.type, m.source, m.qtyDus]),
      [["out", "adjust", 2], ["out", "out", 5], ["in", "in", 10], ["in", "initial", 50]],
    );
    assert.match(r.data.items[0].createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/);
  });
});

describe("stores", () => {
  it("normalises phone numbers to digits and blocks duplicates", async () => {
    let r = await call(stores.POST, { token, body: { name: "Toko Barokah", area: "Pasar", phone: "+62 812-0000-1101", type: "agen" } });
    assert.equal(r.code, "00", r.message);
    assert.equal(r.data.phone, "081200001101");
    assert.equal(r.data.type, "agen");
    assert.match(r.data.code, /^TOKO-\d{3}$/);
    ids.barokah = r.data.storeId;
    r = await call(stores.POST, { token, body: { name: "toko barokah" } });
    assert.equal(r.code, "21");
    r = await call(stores.POST, { token, body: { name: "Toko Lain", phone: "12-ab" } });
    assert.deepEqual([r.code, r.message], ["12", "Nomor telepon tidak valid."]);
  });

  it("edits a store and clears optional fields with null", async () => {
    const r = await call(store.PATCH, { token, params: { storeId: ids.barokah }, body: { phone: null, area: "Gang Melati" } });
    assert.deepEqual([r.code, r.data.phone, r.data.area], ["00", null, "Gang Melati"]);
  });
});

describe("orders, delivery & payments", () => {
  it("validates payment method with 11 / 15 and unknown products with 13", async () => {
    const base = { customerName: "Toko Madura Sejahtera", orderDate: "2026-11-16", items: [{ productId: ids.water, qtyDus: 10 }] };
    let r = await call(orders.POST, { token, body: base });
    assert.deepEqual([r.code, r.message], ["11", "paymentMethod tidak boleh kosong."]);
    r = await call(orders.POST, { token, body: { ...base, paymentMethod: "transfer" } });
    assert.deepEqual([r.status, r.code], [400, "15"]);
    r = await call(orders.POST, { token, body: { ...base, paymentMethod: "bon", items: [{ productId: "P001", qtyDus: 1 }] } });
    assert.equal(r.code, "13");
    r = await call(orders.POST, { token, body: { ...base, paymentMethod: "bon", items: [{ productId: ids.water, qtyDus: 1 }, { productId: ids.water, qtyDus: 2 }] } });
    assert.equal(r.code, "12");
    r = await call(orders.POST, { token, body: { ...base, paymentMethod: "bon", items: [] } });
    assert.equal(r.code, "11");
  });

  it("records a bon order for a new customer (store created by name)", async () => {
    // [v1.5] A store created by name is a toko, and a toko pays lunas only.
    const refused = await call(orders.POST, {
      token,
      body: { customerName: "Toko Madura Sejahtera", orderDate: "2026-11-16", paymentMethod: "bon", items: [{ productId: ids.water, qtyDus: 10 }] },
    });
    assert.deepEqual([refused.status, refused.code, refused.message], [400, "15", "Pelanggan toko hanya bisa bayar lunas (cash). Bon/tempo hanya untuk agen."]);
    assert.equal((await call(stores.GET, { token, query: { search: "sejahtera" } })).data.total, 0, "refused order must not leave the store behind");
    assert.equal((await call(stores.POST, { token, body: { name: "Toko Madura Sejahtera", type: "agen" } })).code, "00");

    const r = await call(orders.POST, {
      token,
      body: { customerName: "Toko Madura Sejahtera", orderDate: "2026-11-16", scheduledDeliveryDate: "2026-11-18", paymentMethod: "bon", items: [{ productId: ids.water, qtyDus: 10 }] },
    });
    assert.equal(r.code, "00", r.message);
    assert.deepEqual(
      { status: r.data.status, paymentMethod: r.data.paymentMethod, paymentStatus: r.data.paymentStatus, totalRp: r.data.totalRp },
      { status: "dipesan", paymentMethod: "bon", paymentStatus: "bon", totalRp: 320000 },
    );
    ids.bonOrder = r.data.orderId;
    ids.sejahtera = r.data.storeId;
    const s = await call(stores.GET, { token, query: { search: "sejahtera" } });
    assert.equal(s.data.total, 1);
  });

  it("cash orders are lunas immediately", async () => {
    const r = await call(orders.POST, { token, body: { storeId: ids.barokah, orderDate: "2026-11-17", paymentMethod: "cash", items: [{ productId: ids.tea, qtyDus: 2 }] } });
    assert.deepEqual([r.data.paymentStatus, r.data.customerName], ["lunas", "Toko Barokah"]);
    ids.cashOrder = r.data.orderId;
    const p = await call(payFull.PATCH, { token, params: { orderId: ids.cashOrder }, body: { paymentStatus: "lunas" } });
    assert.deepEqual([p.status, p.code], [409, "16"]);
  });

  it("refuses a delivery when any item is short and changes nothing", async () => {
    const r = await call(orders.POST, {
      token,
      body: { storeId: ids.barokah, orderDate: "2026-11-17", paymentMethod: "bon", items: [{ productId: ids.water, qtyDus: 1 }, { productId: ids.tea, qtyDus: 20 }] },
    });
    ids.shortOrder = r.data.orderId;
    const s = await call(shortages.GET, { token, params: { orderId: ids.shortOrder } });
    assert.deepEqual(s.data.items, [{ productId: ids.tea, productName: "Teh Gelas", needDus: 20, haveDus: 8 }]);
    const d = await call(deliver.POST, { token, params: { orderId: ids.shortOrder }, body: {} });
    assert.deepEqual([d.status, d.code], [409, "14"]);
    assert.equal(d.message, "Stok tidak mencukupi untuk Teh Gelas (tersedia 8 dus, diminta 20 dus).");
    const water = await call(product.GET, { token, params: { productId: ids.water } });
    assert.equal(water.data.stockDus, 53);
  });

  it("delivers, reduces stock, and blocks a second delivery (20)", async () => {
    const r = await call(deliver.POST, { token, params: { orderId: ids.bonOrder }, body: { deliveryDate: "2026-11-18" } });
    assert.equal(r.code, "00", r.message);
    assert.deepEqual(r.data, { orderId: ids.bonOrder, status: "dikirim", stockAfter: [{ productId: ids.water, stockDus: 43 }] });
    const again = await call(deliver.POST, { token, params: { orderId: ids.bonOrder } });
    assert.equal(again.code, "20");
    const c = await call(cancel.POST, { token, params: { orderId: ids.bonOrder } });
    assert.equal(c.code, "20");
  });

  it("cancels a pending order, voids its bill and blocks delivering it (22)", async () => {
    const c = await call(cancel.POST, { token, params: { orderId: ids.shortOrder } });
    assert.deepEqual([c.code, c.data.status], ["00", "dibatalkan"]);
    const d = await call(deliver.POST, { token, params: { orderId: ids.shortOrder } });
    assert.equal(d.code, "22");
    const p = await call(payPart.POST, { token, params: { orderId: ids.shortOrder }, body: { amountRp: 1000 } });
    assert.equal(p.code, "22");
    const rec = await call(receivables.GET, { token });
    assert.deepEqual(rec.data.items.map((x: { orderId: string }) => x.orderId), [ids.bonOrder]);
    assert.equal(rec.data.totalBonRp, 320000);
  });

  it("lists orders with filters and full detail", async () => {
    const r = await call(orders.GET, { token, query: { status: "dikirim" } });
    assert.deepEqual(r.data.items.map((o: { orderId: string }) => o.orderId), [ids.bonOrder]);
    assert.deepEqual(r.data.items[0].items, [{ productId: ids.water, productName: "Air Mineral Gelas 240 ml", qtyDus: 10, pricePerDusRp: 32000, subtotalRp: 320000 }]);
    const lunas = await call(orders.GET, { token, query: { paymentStatus: "lunas" } });
    assert.deepEqual(lunas.data.items.map((o: { orderId: string }) => o.orderId), [ids.cashOrder]);
    const detail = await call(order.GET, { token, params: { orderId: ids.cashOrder } });
    assert.equal(detail.data.payments.length, 1);
    assert.equal(detail.data.createdBy.userId, ownerId);
  });

  it("partial payments: 24 when over the remainder, then lunas", async () => {
    let r = await call(payPart.POST, { token, params: { orderId: ids.bonOrder }, body: { amountRp: 400000 } });
    assert.deepEqual([r.code, r.message], ["24", "Jumlah bayar melebihi sisa bon."]);
    r = await call(payPart.POST, { token, params: { orderId: ids.bonOrder }, body: { amountRp: 120000 } });
    assert.deepEqual([r.code, r.data.paymentStatus, r.data.remainingRp, r.data.totalBonRp], ["00", "bon", 200000, 200000]);
    r = await call(payFull.PATCH, { token, params: { orderId: ids.bonOrder }, body: { paymentStatus: "lunas", paidDate: "2026-11-25" } });
    assert.deepEqual([r.code, r.data.paymentStatus, r.data.totalBonRp], ["00", "lunas", 0]);
    r = await call(payFull.PATCH, { token, params: { orderId: ids.bonOrder }, body: { paymentStatus: "lunas" } });
    assert.equal(r.code, "16");
  });

  type ReversedEntry = { paymentId: string; reversedAt: string | null; reverseReason: string | null; reversedBy: { userId: string } | null };

  it("owner can reverse a lunas payment; staff cannot; history is kept", async () => {
    const orderId = ids.bonOrder; // lunas after 120.000 + 200.000
    const { upsertUser } = await import("@/lib/server/auth");
    const staffId = await upsertUser({ username: "staff1", password: "password-for-tests", role: "staff" });
    const staffToken = await tokenFor(staffId);

    let r = await call(reverseR.POST, { token: staffToken, params: { orderId }, body: { reason: "salah input" } });
    assert.deepEqual([r.status, r.code], [403, "26"]);
    r = await call(reverseR.POST, { token, params: { orderId }, body: {} });
    assert.equal(r.code, "11"); // reason is required

    r = await call(reverseR.POST, { token, params: { orderId }, body: { reason: "salah input" } });
    assert.equal(r.code, "00", r.message);
    assert.deepEqual([r.data.reversedCount, r.data.paymentStatus, r.data.paidRp, r.data.remainingRp], [2, "bon", 0, 320000]);
    assert.equal(r.data.totalBonRp >= 320000, true);

    const detail = await call(order.GET, { token, params: { orderId } });
    assert.equal(detail.data.paymentStatus, "bon");
    assert.equal(detail.data.paidRp, 0);
    const entries: ReversedEntry[] = detail.data.payments;
    assert.equal(entries.length, 2); // kept as history
    assert.equal(entries.every((e) => e.reversedAt && e.reverseReason === "salah input" && e.reversedBy?.userId === ownerId), true);

    r = await call(reverseR.POST, { token, params: { orderId }, body: { reason: "lagi" } });
    assert.equal(r.code, "23"); // nothing left to reverse

    // It can be paid again, and a single entry can be reversed.
    r = await call(payPart.POST, { token, params: { orderId }, body: { amountRp: 100000 } });
    assert.equal(r.code, "00", r.message);
    const again = await call(order.GET, { token, params: { orderId } });
    const entry = (again.data.payments as ReversedEntry[]).find((e) => !e.reversedAt)!;
    r = await call(reverseR.POST, { token, params: { orderId }, body: { paymentId: entry.paymentId, reason: "salah jumlah" } });
    assert.deepEqual([r.code, r.data.reversedCount, r.data.remainingRp], ["00", 1, 320000]);
    r = await call(payFull.PATCH, { token, params: { orderId }, body: { paymentStatus: "lunas" } });
    assert.deepEqual([r.code, r.data.paymentStatus], ["00", "lunas"]); // back to lunas for the next tests
  });

  it("store payment splits across bons oldest first", async () => {
    const mk = async (date: string, qty: number) =>
      (await call(orders.POST, { token, body: { storeId: ids.sejahtera, orderDate: date, paymentMethod: "bon", items: [{ productId: ids.water, qtyDus: qty }] } })).data.orderId;
    const older = await mk("2026-11-19", 1); // 32.000
    const newer = await mk("2026-11-20", 2); // 64.000
    let r = await call(storePay.POST, { token, params: { storeId: ids.sejahtera }, body: { amountRp: 200000 } });
    assert.equal(r.code, "24");
    r = await call(storePay.POST, { token, params: { storeId: ids.sejahtera }, body: { amountRp: 50000 } });
    assert.equal(r.code, "00", r.message);
    assert.deepEqual(r.data, {
      storeId: ids.sejahtera,
      outstandingRp: 46000,
      orders: [
        { orderId: older, paidRp: 32000, remainingRp: 0, paymentStatus: "lunas" },
        { orderId: newer, paidRp: 18000, remainingRp: 46000, paymentStatus: "bon" },
      ],
    });
    const b = await call(byStore.GET, { token });
    assert.deepEqual(b.data.items.map((x: { storeId: string; outstandingRp: number; openBonCount: number }) => [x.storeId, x.outstandingRp, x.openBonCount]), [[ids.sejahtera, 46000, 1]]);
  });

  it("two simultaneous deliveries can't both take the last stock", async () => {
    const stock = (await call(product.GET, { token, params: { productId: ids.tea } })).data.stockDus; // 8
    const mk = async () =>
      (await call(orders.POST, { token, body: { storeId: ids.barokah, paymentMethod: "cash", items: [{ productId: ids.tea, qtyDus: stock }] } })).data.orderId;
    const [a, b] = [await mk(), await mk()];
    const results = await Promise.all([a, b].map((orderId) => call(deliver.POST, { token, params: { orderId } })));
    assert.deepEqual(results.map((r) => r.code).sort(), ["00", "14"]);
    const after = await call(product.GET, { token, params: { productId: ids.tea } });
    assert.equal(after.data.stockDus, 0);
    assert.equal(after.data.stockStatus, "habis");
  });
});

describe("dashboard", () => {
  it("numbers agree with the other endpoints", async () => {
    const r = await call(dashboard.GET, { token, query: { from: "2026-11-01", to: "2026-12-31" } });
    assert.equal(r.code, "00", r.message);
    const rec = await call(receivables.GET, { token });
    assert.equal(r.data.totalBonRp, rec.data.totalBonRp);
    assert.equal(r.data.totalSoldDus, r.data.salesTrend.reduce((s: number, d: { soldDus: number }) => s + d.soldDus, 0));
    assert.equal(r.data.lowStockCount, (await call(products.GET, { token, query: { lowStock: true } })).data.total);
    assert.equal(r.data.bonStoreCount, 1);
    for (const k of ["totalOrders", "totalSoldDus", "totalBonRp", "lowStockCount", "salesByProduct", "stockByProduct", "salesTrend"]) assert.ok(k in r.data, k);
    assert.equal(r.data.weeklySalesRp.length, 6);
  });
});

describe("v1.4: archive, delete, order edits", () => {
  const names = (r: { data: { items: { name: string }[] } }) => r.data.items.map((x) => x.name);

  it("archives a product: hidden from archived=false, kept with stock and history", async () => {
    const c = await call(products.POST, { token, body: { name: "Sirup Arsip", category: "Sirup", initialStockDus: 5, pricePerDusRp: 50000 } });
    ids.syrup = c.data.productId;
    let r = await call(product.PATCH, { token, params: { productId: ids.syrup }, body: { archived: true } });
    assert.equal(r.code, "00", r.message);
    assert.deepEqual([r.data.archived, r.data.stockDus], [true, 5]);

    assert.ok(names(await call(products.GET, { token, query: { archived: true, limit: 100 } })).includes("Sirup Arsip"));
    assert.ok(!names(await call(products.GET, { token, query: { archived: false, limit: 100 } })).includes("Sirup Arsip"));
    const all = await call(products.GET, { token, query: { limit: 100 } });
    assert.ok(names(all).includes("Sirup Arsip"), "no filter = all");
    assert.equal(all.data.items.find((x: { name: string }) => x.name === "Air Mineral Gelas 240 ml").archived, false);

    r = await call(product.PATCH, { token, params: { productId: ids.syrup }, body: { archived: "maybe" } });
    assert.deepEqual([r.code, r.message], ["12", "Format archived tidak valid."]);
    r = await call(product.PATCH, { token, params: { productId: ids.syrup }, body: { archived: null } });
    assert.equal(r.code, "11");
    r = await call(product.PATCH, { token, params: { productId: ids.syrup }, body: { archived: false } });
    assert.equal(r.data.archived, false);
    const a = await call(audit.GET, { token, query: { entity: "product", entityId: ids.syrup } });
    assert.ok(a.data.items.some((x: { changes: Record<string, unknown> }) => "archived" in x.changes));
  });

  it("deletes a product only when it was never in an order (25 otherwise)", async () => {
    const r = await call(product.DELETE, { token, params: { productId: ids.syrup } });
    assert.deepEqual([r.code, r.message, r.data], ["00", "Produk berhasil dihapus.", { productId: ids.syrup }]);
    assert.equal((await call(product.GET, { token, params: { productId: ids.syrup } })).code, "13");
    assert.equal((await call(movements.GET, { token, query: { productId: ids.syrup } })).data.total, 0);
    assert.equal((await call(product.DELETE, { token, params: { productId: ids.syrup } })).code, "13");

    const used = await call(product.DELETE, { token, params: { productId: ids.water } });
    assert.deepEqual([used.status, used.code], [409, "25"]);
    assert.equal((await call(product.GET, { token, params: { productId: ids.water } })).code, "00");
  });

  it("archives and deletes stores with the same rules", async () => {
    const c = await call(stores.POST, { token, body: { name: "Toko Arsip" } });
    ids.archStore = c.data.storeId;
    const r = await call(store.PATCH, { token, params: { storeId: ids.archStore }, body: { archived: true } });
    assert.deepEqual([r.code, r.data.archived], ["00", true]);
    assert.deepEqual(names(await call(stores.GET, { token, query: { archived: true } })), ["Toko Arsip"]);
    assert.ok(!names(await call(stores.GET, { token, query: { archived: false, limit: 100 } })).includes("Toko Arsip"));

    const d = await call(store.DELETE, { token, params: { storeId: ids.archStore } });
    assert.deepEqual([d.code, d.data], ["00", { storeId: ids.archStore }]);
    assert.equal((await call(store.GET, { token, params: { storeId: ids.archStore } })).code, "13");
    const used = await call(store.DELETE, { token, params: { storeId: ids.barokah } });
    assert.deepEqual([used.status, used.code], [409, "25"]);
  });

  it("edits a pending order: existing lines keep their price, new lines use today's", async () => {
    const k = await call(products.POST, { token, body: { name: "Kopi Sachet", category: "Kopi", initialStockDus: 20, pricePerDusRp: 10000 } });
    ids.coffee = k.data.productId;
    const o = await call(orders.POST, { token, body: { storeId: ids.barokah, orderDate: "2026-11-20", paymentMethod: "bon", items: [{ productId: ids.coffee, qtyDus: 2 }] } });
    ids.editOrder = o.data.orderId;
    await call(product.PATCH, { token, params: { productId: ids.coffee }, body: { pricePerDusRp: 12000 } });
    const waterPrice = (await call(product.GET, { token, params: { productId: ids.water } })).data.pricePerDusRp;

    const r = await call(order.PATCH, {
      token,
      params: { orderId: ids.editOrder },
      body: { scheduledDeliveryDate: "2026-11-22", items: [{ productId: ids.coffee, qtyDus: 3 }, { productId: ids.water, qtyDus: 1 }] },
    });
    assert.equal(r.code, "00", r.message);
    assert.equal(r.message, "Pesanan berhasil diperbarui.");
    assert.equal(r.data.scheduledDeliveryDate, "2026-11-22");
    const price = Object.fromEntries(r.data.items.map((i: { productId: string; pricePerDusRp: number }) => [i.productId, i.pricePerDusRp]));
    assert.deepEqual(price, { [ids.coffee]: 10000, [ids.water]: waterPrice });
    assert.deepEqual([r.data.totalRp, r.data.remainingRp], [30000 + waterPrice, 30000 + waterPrice]);

    const cleared = await call(order.PATCH, { token, params: { orderId: ids.editOrder }, body: { scheduledDeliveryDate: null } });
    assert.deepEqual([cleared.data.scheduledDeliveryDate, cleared.data.items.length], [null, 2]);
  });

  it("validates order edits and refuses delivered (20) or cancelled (22) orders", async () => {
    const at = (body: unknown, orderId = ids.editOrder) => call(order.PATCH, { token, params: { orderId }, body });
    assert.equal((await at({ scheduledDeliveryDate: "2026-11-01" })).code, "12");
    assert.equal((await at({ items: [] })).code, "11");
    assert.equal((await at({ items: [{ productId: ids.coffee, qtyDus: 1 }, { productId: ids.coffee, qtyDus: 2 }] })).code, "12");
    assert.equal((await at({ items: [{ productId: ids.coffee, qtyDus: 0 }] })).code, "12");
    assert.equal((await at({ items: [{ productId: crypto.randomUUID(), qtyDus: 1 }] })).code, "13");
    assert.equal((await at({ scheduledDeliveryDate: "2026-11-25" }, crypto.randomUUID())).code, "13");
    assert.equal((await at({ scheduledDeliveryDate: "2026-11-25" }, ids.bonOrder)).code, "20");
    assert.equal((await at({ scheduledDeliveryDate: "2026-11-25" }, ids.shortOrder)).code, "22");
  });

  it("keeps the bill in step: cash stays lunas, a bon can't drop below what's paid (24)", async () => {
    const cash = await call(orders.POST, { token, body: { storeId: ids.barokah, orderDate: "2026-11-20", paymentMethod: "cash", items: [{ productId: ids.coffee, qtyDus: 2 }] } });
    const r = await call(order.PATCH, { token, params: { orderId: cash.data.orderId }, body: { items: [{ productId: ids.coffee, qtyDus: 4 }] } });
    assert.deepEqual([r.data.totalRp, r.data.paidRp, r.data.paymentStatus], [48000, 48000, "lunas"]);

    const pay = await call(payPart.POST, { token, params: { orderId: ids.editOrder }, body: { amountRp: 30000 } });
    assert.equal(pay.code, "00", pay.message);
    const low = await call(order.PATCH, { token, params: { orderId: ids.editOrder }, body: { items: [{ productId: ids.coffee, qtyDus: 1 }] } });
    assert.deepEqual([low.status, low.code], [400, "24"]);
    const d = await call(order.GET, { token, params: { orderId: ids.editOrder } });
    assert.equal(d.data.items.length, 2, "nothing changed");
  });

  it("reverts a delivery: stock comes back as an audited movement, order is pending again", async () => {
    const o = await call(orders.POST, { token, body: { storeId: ids.barokah, orderDate: "2026-11-20", paymentMethod: "bon", items: [{ productId: ids.coffee, qtyDus: 2 }] } });
    ids.revertOrder = o.data.orderId;
    const stock = async () => (await call(product.GET, { token, params: { productId: ids.coffee } })).data.stockDus;
    const before = await stock();
    await call(deliver.POST, { token, params: { orderId: ids.revertOrder }, body: { deliveryDate: "2026-11-21" } });
    assert.equal(await stock(), before - 2);

    const r = await call(revert.POST, { token, params: { orderId: ids.revertOrder } });
    assert.equal(r.code, "00", r.message);
    assert.deepEqual(r.data, { orderId: ids.revertOrder, status: "dipesan", stockAfter: [{ productId: ids.coffee, stockDus: before }] });
    assert.equal(await stock(), before);
    const d = await call(order.GET, { token, params: { orderId: ids.revertOrder } });
    assert.deepEqual([d.data.status, d.data.deliveredDate, d.data.deliveredAt, d.data.deliveredBy, d.data.remainingRp], ["dipesan", null, null, null, 24000]);

    const m = await call(movements.GET, { token, query: { productId: ids.coffee, source: "delivery" } });
    assert.deepEqual(
      m.data.items.map((x: { type: string; qtyDus: number; note: string | null; referenceId: string }) => [x.type, x.qtyDus, x.note, x.referenceId]),
      [["in", 2, "Pengiriman dibatalkan", ids.revertOrder], ["out", 2, null, ids.revertOrder]],
    );
    assert.equal((await call(revert.POST, { token, params: { orderId: ids.revertOrder } })).code, "20");
    assert.equal((await call(revert.POST, { token, params: { orderId: ids.shortOrder } })).code, "22");

    // Deliver and revert again: still balanced.
    await call(deliver.POST, { token, params: { orderId: ids.revertOrder }, body: {} });
    await call(revert.POST, { token, params: { orderId: ids.revertOrder } });
    assert.equal(await stock(), before);
  });

  it("reopens a cancelled order and its bill counts again", async () => {
    const c = await call(cancel.POST, { token, params: { orderId: ids.revertOrder } });
    assert.equal(c.code, "00");
    const r = await call(reopen.POST, { token, params: { orderId: ids.revertOrder } });
    assert.deepEqual([r.code, r.data], ["00", { orderId: ids.revertOrder, status: "dipesan" }]);
    const d = await call(order.GET, { token, params: { orderId: ids.revertOrder } });
    assert.deepEqual([d.data.status, d.data.cancelledAt, d.data.cancelledBy], ["dipesan", null, null]);
    const rec = await call(receivables.GET, { token, query: { limit: 100 } });
    assert.ok(rec.data.items.some((x: { orderId: string }) => x.orderId === ids.revertOrder));
    const pay = await call(payPart.POST, { token, params: { orderId: ids.revertOrder }, body: { amountRp: 1000 } });
    assert.equal(pay.code, "00", "the bill is payable again");

    assert.equal((await call(reopen.POST, { token, params: { orderId: ids.revertOrder } })).code, "22");
    assert.equal((await call(reopen.POST, { token, params: { orderId: ids.bonOrder } })).code, "20");
  });
});

describe("v1.5: toko / agen", () => {
  it("defaults to toko, validates the type and filters by it", async () => {
    let r = await call(stores.POST, { token, body: { name: "Toko Lunas Jaya" } });
    assert.deepEqual([r.code, r.data.type], ["00", "toko"]);
    ids.lunasJaya = r.data.storeId;
    r = await call(stores.POST, { token, body: { name: "Toko Salah Tipe", type: "grosir" } });
    assert.deepEqual([r.status, r.code], [400, "12"]);
    r = await call(store.GET, { token, params: { storeId: ids.lunasJaya } });
    assert.equal(r.data.type, "toko");

    const agen = await call(stores.GET, { token, query: { type: "agen", limit: 100 } });
    assert.ok(agen.data.items.length > 0 && agen.data.items.every((s: { type: string }) => s.type === "agen"));
    const toko = await call(stores.GET, { token, query: { type: "toko", limit: 100 } });
    assert.ok(toko.data.items.some((s: { storeId: string }) => s.storeId === ids.lunasJaya));
    assert.ok(toko.data.items.every((s: { type: string }) => s.type === "toko"));
    assert.equal((await call(stores.GET, { token, query: { type: "grosir" } })).code, "12");
  });

  it("a toko can order cash but not bon", async () => {
    const body = { storeId: ids.lunasJaya, orderDate: "2026-11-24", items: [{ productId: ids.water, qtyDus: 1 }] };
    const bon = await call(orders.POST, { token, body: { ...body, paymentMethod: "bon" } });
    assert.deepEqual([bon.status, bon.code], [400, "15"]);
    const cash = await call(orders.POST, { token, body: { ...body, paymentMethod: "cash" } });
    assert.deepEqual([cash.code, cash.data.paymentStatus], ["00", "lunas"]);
  });

  it("agen → toko blocks new bon but keeps the old bon payable", async () => {
    const c = await call(stores.POST, { token, body: { name: "Agen Tempo Makmur", type: "agen" } });
    const storeId = c.data.storeId;
    const old = await call(orders.POST, { token, body: { storeId, orderDate: "2026-11-24", paymentMethod: "bon", items: [{ productId: ids.water, qtyDus: 1 }] } });
    assert.deepEqual([old.code, old.data.paymentStatus], ["00", "bon"]);

    const p = await call(store.PATCH, { token, params: { storeId }, body: { type: "toko" } });
    assert.deepEqual([p.code, p.data.type, p.data.openBonCount], ["00", "toko", 1]);
    assert.equal((await call(store.PATCH, { token, params: { storeId }, body: { type: null } })).code, "11");

    const next = await call(orders.POST, { token, body: { storeId, orderDate: "2026-11-25", paymentMethod: "bon", items: [{ productId: ids.water, qtyDus: 1 }] } });
    assert.equal(next.code, "15");
    const pay = await call(payFull.PATCH, { token, params: { orderId: old.data.orderId }, body: { paymentStatus: "lunas" } });
    assert.deepEqual([pay.code, pay.data.paymentStatus], ["00", "lunas"]);
  });
});

describe("AI: predictions & chat", () => {
  before(async () => {
    // Fresh, longer history so products have ≥ 14 sales days.
    await runSeed({ ownerId, weeks: 12 });
  });

  it("returns 19 / 503 when the AI service is down", async () => {
    process.env.AI_SERVICE_URL = "http://127.0.0.1:9";
    const r = await call(predictions.GET, { token });
    assert.deepEqual([r.status, r.code], [503, "19"]);
    delete process.env.AI_SERVICE_URL;
  });

  it("builds sales history, calls the AI service and enriches the answer", async () => {
    const ai = await startFakeAi((_path, body) =>
      aiOk({
        modelName: "stock_forecast",
        modelVersion: "0.1.0",
        generatedAt: "2026-11-17T15:00:00+07:00",
        horizonDays: body.horizonDays,
        predictions: body.products.map((p: { productId: string }) => ({ productId: p.productId, predictedDemandDus: 20, recommendedRestockDus: 5, stockStatus: "menipis" })),
      }),
    );
    process.env.AI_SERVICE_URL = ai.url;
    process.env.AI_SERVICE_API_KEY = "k3y";
    try {
      const r = await call(predictions.GET, { token, query: { horizonDays: 14 } });
      assert.equal(r.code, "00", r.message);
      const sent = ai.calls[0];
      assert.equal(sent.path, "/api/v1/predict/stock");
      assert.equal(sent.apiKey, "k3y");
      assert.equal(sent.body.horizonDays, 14);
      for (const p of sent.body.products) assert.ok(p.salesHistory.length >= 14);
      assert.equal(r.data.predictions.length + r.data.insufficientHistory.length, 8);
      assert.ok(r.data.predictions.length > 0);
      assert.ok(r.data.predictions.every((p: { productName: string; currentStockDus: number }) => p.productName && Number.isInteger(p.currentStockDus)));
      assert.equal((await call(predictions.GET, { token, query: { horizonDays: 31 } })).code, "12");
    } finally {
      await ai.close();
      delete process.env.AI_SERVICE_URL;
    }
  });

  it("chat anonymises store names, maps them back and keeps history", async () => {
    const ai = await startFakeAi((_path, body) => {
      const refs = (body.context.receivables ?? []).map((r: { customerRef: string }) => r.customerRef);
      return aiOk({ sessionId: body.sessionId, answer: `Masih bon: ${refs.join(", ")}.`, intent: "pembayaran", answerType: "data", generatedAt: "2026-11-18T10:05:00+07:00" });
    });
    process.env.AI_SERVICE_URL = ai.url;
    try {
      const r = await call(chat.POST, { token, body: { question: "Toko mana yang masih bon?" } });
      assert.equal(r.code, "00", r.message);
      const sent = ai.calls[0].body;
      assert.ok(sent.context.receivables.length > 0);
      assert.equal(sent.context.stock, undefined, "only relevant context is sent");
      assert.ok(!JSON.stringify(sent).includes("Toko Madura"), "store names never reach the AI service");
      assert.ok(!/TOKO-\d+/.test(r.data.answer));
      assert.match(r.data.answer, /Toko Madura|Warung|Agen/);

      const again = await call(chat.POST, { token, body: { sessionId: r.data.sessionId, question: "Stok apa yang menipis?" } });
      assert.equal(again.data.sessionId, r.data.sessionId);
      const h = await call(chatHistory.GET, { token, query: { sessionId: r.data.sessionId } });
      assert.deepEqual(h.data.items.map((x: { question: string }) => x.question), ["Toko mana yang masih bon?", "Stok apa yang menipis?"]);

      const second = await call(chat.POST, { token, body: { question: "Penjualan minggu ini?" } });
      assert.notEqual(second.data.sessionId, r.data.sessionId);
      const list = await call(chatSessions.GET, { token });
      assert.equal(list.code, "00", list.message);
      assert.equal(list.data.total, 2);
      assert.deepEqual(
        list.data.items.map((x: { sessionId: string; title: string; messageCount: number }) => [x.sessionId, x.title, x.messageCount]),
        [
          [second.data.sessionId, "Penjualan minggu ini?", 1],
          [r.data.sessionId, "Toko mana yang masih bon?", 2],
        ],
      );

      const other = await tokenFor(await createUser("staff1"));
      assert.equal((await call(chatHistory.GET, { token: other, query: { sessionId: r.data.sessionId } })).code, "13");
      assert.equal((await call(chatSessions.GET, { token: other })).data.total, 0);
      assert.equal((await call(chat.POST, { token, body: { question: "" } })).code, "11");
    } finally {
      await ai.close();
      delete process.env.AI_SERVICE_URL;
    }
  });

  // The AI service answers 400 to more than 50 entries per list or to a negative stock.
  it("chat keeps the stock context within the AI service limits", async () => {
    const db = getDb();
    const [cat] = await db.insert(schema.categories).values({ name: "Uji Batas AI" }).returning();
    const rows = await db
      .insert(schema.products)
      .values([
        ...Array.from({ length: 55 }, (_, i) => ({ name: `Batas Uji ${i}`, categoryId: cat.id, pricePerDusRp: 1000, minStockDus: 1000 })),
        { name: "Kelapa Murni Segar", categoryId: cat.id, pricePerDusRp: 1000, minStockDus: 0 },
        { name: "Produk Lama", categoryId: cat.id, pricePerDusRp: 1000, minStockDus: 9999, archived: true },
      ])
      .returning();
    const idOf = (name: string) => rows.find((r) => r.name === name)!.id;
    await db.insert(schema.stockMovements).values([
      { productId: idOf("Batas Uji 0"), type: "adjust", qtyDus: -3, note: "uji" },
      { productId: idOf("Kelapa Murni Segar"), type: "in", qtyDus: 5000 },
    ]);

    const ai = await startFakeAi((_path, body) => aiOk({ sessionId: body.sessionId, answer: "ok", intent: "stok", answerType: "data", generatedAt: "2026-11-18T10:05:00+07:00" }));
    process.env.AI_SERVICE_URL = ai.url;
    try {
      const ask = async (question: string) => {
        const r = await call(chat.POST, { token, body: { question } });
        assert.equal(r.code, "00", r.message);
        return ai.calls.at(-1)!.body.context.stock as { productName: string; stockDus: number }[];
      };
      const low = await ask("Stok apa yang menipis?");
      assert.equal(low.length, 50);
      assert.equal(low[0].productName, "Batas Uji 0", "lowest stock comes first");
      assert.equal(low[0].stockDus, 0, "negative stock is sent as 0");
      assert.ok(!low.some((p) => p.productName === "Produk Lama"), "archived products do not take a place");
      assert.ok(!low.some((p) => p.productName === "Kelapa Murni Segar"));

      const named = await ask("Stok kelapa murni segar tinggal berapa?");
      assert.deepEqual(named.map((p) => p.productName), ["Kelapa Murni Segar"], "only the product named in the question is sent");
    } finally {
      await ai.close();
      delete process.env.AI_SERVICE_URL;
    }
  });

  it("chat sends only the 50 largest receivables", async () => {
    const productId = (await call(products.GET, { token, query: { search: "Kelapa Murni Segar" } })).data.items[0].productId;
    for (let i = 1; i <= 51; i++) {
      const s = await call(stores.POST, { token, body: { name: `Agen Batas ${i}`, phone: `0812000${String(i).padStart(4, "0")}`, area: "Uji", type: "agen" } });
      assert.equal(s.code, "00", s.message);
      const o = await call(orders.POST, { token, body: { storeId: s.data.storeId, orderDate: "2026-11-25", paymentMethod: "bon", items: [{ productId, qtyDus: 100 + i }] } });
      assert.equal(o.code, "00", o.message);
    }
    const ai = await startFakeAi((_path, body) => aiOk({ sessionId: body.sessionId, answer: "ok", intent: "pembayaran", answerType: "data", generatedAt: "2026-11-18T10:05:00+07:00" }));
    process.env.AI_SERVICE_URL = ai.url;
    try {
      assert.equal((await call(chat.POST, { token, body: { question: "Toko mana yang masih bon?" } })).code, "00");
      const sent = ai.calls[0].body.context.receivables.map((r: { totalBonRp: number }) => r.totalBonRp);
      assert.equal(sent.length, 50);
      assert.deepEqual(sent, [...sent].sort((a: number, b: number) => b - a));
    } finally {
      await ai.close();
      delete process.env.AI_SERVICE_URL;
    }
  });

  it("chat hides store names in the question and answers for a store without bon", async () => {
    const s = await call(stores.POST, { token, body: { name: "Warung Cempaka Wangi", phone: "081299990001", area: "Uji", type: "toko" } });
    assert.equal(s.code, "00", s.message);
    const ai = await startFakeAi((_path, body) =>
      aiOk({ sessionId: body.sessionId, answer: `Tidak ada bon tersisa untuk ${body.question.match(/TOKO-\d+/)?.[0]}.`, intent: "pembayaran", answerType: "data", generatedAt: "2026-11-18T10:05:00+07:00" }),
    );
    process.env.AI_SERVICE_URL = ai.url;
    try {
      const question = "Bon Warung Cempaka Wangi berapa?";
      const r = await call(chat.POST, { token, body: { question } });
      assert.equal(r.code, "00", r.message);
      assert.equal(r.data.answer, "Tidak ada bon tersisa untuk Warung Cempaka Wangi.");
      const sent = ai.calls[0].body;
      assert.ok(!/cempaka/i.test(JSON.stringify(sent)), "the typed store name never reaches the AI service");
      const code = sent.question.match(/TOKO-\d+/)[0];
      assert.equal(sent.context.receivables.length, 50);
      assert.equal(sent.context.receivables[0].customerRef, code, "a named store is sent even when over 50 others owe more");
      assert.equal(sent.context.receivables[0].totalBonRp, 0);
      const h = await call(chatHistory.GET, { token, query: { sessionId: r.data.sessionId } });
      assert.equal(h.data.items[0].question, question, "history keeps what the user typed");
    } finally {
      await ai.close();
      delete process.env.AI_SERVICE_URL;
    }
  });

  it("maps an LLM quota error to 19 / 429", async () => {
    const ai = await startFakeAi(() => ({ status: 429, json: { responseMessage: "Kuota LLM habis", responseCode: "15", data: null } }));
    process.env.AI_SERVICE_URL = ai.url;
    try {
      const r = await call(chat.POST, { token, body: { question: "Penjualan minggu ini?" } });
      assert.deepEqual([r.status, r.code], [429, "19"]);
    } finally {
      await ai.close();
      delete process.env.AI_SERVICE_URL;
    }
  });
});
