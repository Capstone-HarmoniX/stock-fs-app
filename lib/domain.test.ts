import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addProduct,
  addStockIn,
  addStore,
  adjustStock,
  createOrder,
  deliverOrder,
  recordPayment,
  recordStorePayment,
  remaining,
  stockByProduct,
  stockStatus,
  totalOutstanding,
  type Ctx,
} from "./domain.ts";
import type { AppState, Result } from "./types.ts";

function ctx(): Ctx {
  let n = 0;
  return { now: "2026-11-20T08:00:00.000Z", id: () => `id${++n}` };
}

const empty: AppState = { products: [], movements: [], stores: [], orders: [], payments: [] };

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const tehGelas = { name: "Teh Gelas", size: "180 ml", category: "Teh", unitsPerDus: 24, pricePerDus: 20000, minStockDus: 10 };

function setup(initialStock = 50) {
  const c = ctx();
  let s = unwrap(addProduct(empty, tehGelas, initialStock, c));
  const productId = s.products[0].id;
  const r = unwrap(addStore(s, { name: "Toko Pak Slamet", area: "Pasar" }, c));
  s = r.state;
  return { s, c, productId, storeId: r.store.id };
}

test("stok awal 50 + masuk 10 − keluar 5 = 55 dus", () => {
  const { s: s0, c, productId, storeId } = setup(50);
  let s = unwrap(addStockIn(s0, productId, 10, "", c));
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 5 }] }, c));
  s = unwrap(deliverOrder(state, order.id, "cash", c));
  assert.equal(stockByProduct(s).get(productId), 55);
});

test("jumlah kosong, nol atau negatif ditolak", () => {
  const { s, c, productId } = setup();
  for (const bad of [0, -5, Number.NaN, 2.5]) {
    const r = addStockIn(s, productId, bad, "", c);
    assert.equal(r.ok, false);
  }
});

test("pengiriman 10 dus mengurangi stok 10", () => {
  const { s, c, productId, storeId } = setup(50);
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 10 }] }, c));
  assert.equal(stockByProduct(state).get(productId), 50, "pesanan belum mengubah stok");
  const after = unwrap(deliverOrder(state, order.id, "bon", c));
  assert.equal(stockByProduct(after).get(productId), 40);
});

test("pengiriman melebihi stok ditolak dan stok tidak berubah", () => {
  const { s, c, productId, storeId } = setup(5);
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 10 }] }, c));
  const r = deliverOrder(state, order.id, "cash", c);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.error : "", /kurang 5 dus/);
  assert.equal(stockByProduct(state).get(productId), 5);
});

test("metode pembayaran kosong ditolak", () => {
  const { s, c, productId, storeId } = setup();
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 1 }] }, c));
  assert.equal(deliverOrder(state, order.id, undefined, c).ok, false);
});

test("bon dibayar sebagian lalu lunas, total bon ikut berubah", () => {
  const { s, c, productId, storeId } = setup();
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 10 }] }, c));
  let after = unwrap(deliverOrder(state, order.id, "bon", c));
  assert.equal(totalOutstanding(after), 200000);
  const pid = after.payments[0].id;
  after = unwrap(recordPayment(after, pid, 50000, c));
  assert.equal(totalOutstanding(after), 150000);
  assert.equal(recordPayment(after, pid, 150001, c).ok, false, "tidak boleh melebihi sisa");
  after = unwrap(recordPayment(after, pid, 150000, c));
  assert.equal(remaining(after.payments[0]), 0);
  assert.equal(totalOutstanding(after), 0);
});

test("pembayaran toko dibagi ke bon terlama lebih dulu", () => {
  const { s, c, productId, storeId } = setup(100);
  let st = s;
  for (const qty of [5, 5]) {
    const { state, order } = unwrap(createOrder(st, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: qty }] }, c));
    st = unwrap(deliverOrder(state, order.id, "bon", c));
  }
  st = unwrap(recordStorePayment(st, storeId, 150000, c));
  assert.deepEqual(st.payments.map(remaining), [0, 50000]);
});

test("status stok: aman di atas minimum, menipis di bawah, habis di 0", () => {
  assert.equal(stockStatus(15, 10), "aman");
  assert.equal(stockStatus(10, 10), "aman", "sama dengan minimum masih aman");
  assert.equal(stockStatus(5, 10), "menipis");
  assert.equal(stockStatus(0, 10), "habis");
});

test("hitung ulang stok menyimpan selisih", () => {
  const { s, c, productId } = setup(50);
  const after = unwrap(adjustStock(s, productId, 47, "", c));
  assert.equal(stockByProduct(after).get(productId), 47);
  assert.equal(after.movements.at(-1)?.qtyDus, -3);
  assert.equal(adjustStock(after, productId, 47, "", c).ok, false);
});
