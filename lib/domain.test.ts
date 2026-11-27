import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addProduct,
  addStockIn,
  addStore,
  adjustStock,
  cancelOrder,
  createOrder,
  deleteProduct,
  deleteStore,
  deliverOrder,
  recordPayment,
  recordStorePayment,
  remaining,
  reopenOrder,
  revertDelivery,
  setProductArchived,
  setStoreArchived,
  stockByProduct,
  stockStatus,
  totalOutstanding,
  updateOrder,
  updateProduct,
  updateStore,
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

test("ubah toko mengganti data dan menolak nama duplikat", () => {
  const { s, c, storeId } = setup();
  const r = unwrap(addStore(s, { name: "Toko Lain", area: "Pasar" }, c));
  const after = unwrap(updateStore(r.state, storeId, { name: "Toko Barokah", area: "Gang Melati", phone: "0812" }));
  const toko = after.stores.find((t) => t.id === storeId);
  assert.equal(toko?.name, "Toko Barokah");
  assert.equal(toko?.area, "Gang Melati");
  assert.equal(updateStore(after, storeId, { name: "Toko Lain", area: "" }).ok, false, "nama yang sudah dipakai ditolak");
  assert.equal(updateStore(after, storeId, { name: "  ", area: "" }).ok, false, "nama kosong ditolak");
});

test("hapus toko tanpa pesanan berhasil, yang punya riwayat ditolak", () => {
  const { s, c, productId, storeId } = setup();
  const tanpaPesanan = unwrap(deleteStore(s, storeId));
  assert.equal(tanpaPesanan.stores.some((t) => t.id === storeId), false);
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 1 }] }, c));
  assert.ok(order);
  const r = deleteStore(state, storeId);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.error : "", /Arsipkan/);
});

test("arsip toko menandai tanpa menghapus riwayat", () => {
  const { s, storeId } = setup();
  const archived = unwrap(setStoreArchived(s, storeId, true));
  assert.equal(archived.stores.find((t) => t.id === storeId)?.archived, true);
  const active = unwrap(setStoreArchived(archived, storeId, false));
  assert.equal(active.stores.find((t) => t.id === storeId)?.archived, undefined);
});

test("ubah pesanan mengganti tanggal dan barang, harga lama dipertahankan", () => {
  const { s, c, productId, storeId } = setup();
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 5 }] }, c));
  // Harga produk naik setelah pesanan dibuat.
  const after = unwrap(updateProduct(state, productId, { ...tehGelas, pricePerDus: 25000 }));
  const edited = unwrap(updateOrder(after, order.id, { deliveryDate: "2026-11-27", items: [{ productId, qtyDus: 8 }] }));
  const updated = edited.orders.find((o) => o.id === order.id);
  assert.equal(updated?.deliveryDate, "2026-11-27");
  assert.equal(updated?.items[0].qtyDus, 8);
  assert.equal(updated?.items[0].pricePerDus, 20000, "harga saat pesanan dibuat tetap dipakai");
});

test("pesanan terkirim atau batal tidak bisa diubah", () => {
  const { s, c, productId, storeId } = setup();
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 1 }] }, c));
  const delivered = unwrap(deliverOrder(state, order.id, "cash", c));
  assert.equal(updateOrder(delivered, order.id, { deliveryDate: "2026-11-27", items: [{ productId, qtyDus: 2 }] }).ok, false);
  assert.equal(updateOrder(state, order.id, { deliveryDate: "2026-11-27", items: [] }).ok, false, "barang kosong ditolak");
});

test("pengiriman dikembalikan: stok balik, bon hilang, pesanan menunggu lagi", () => {
  const { s, c, productId, storeId } = setup(50);
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 10 }] }, c));
  const delivered = unwrap(deliverOrder(state, order.id, "bon", c));
  assert.equal(stockByProduct(delivered).get(productId), 40);
  assert.equal(delivered.payments.length, 1);
  const reverted = unwrap(revertDelivery(delivered, order.id, c));
  const updated = reverted.orders.find((o) => o.id === order.id);
  assert.equal(updated?.status, "confirmed");
  assert.equal(updated?.deliveredAt, undefined);
  assert.equal(stockByProduct(reverted).get(productId), 50, "stok kembali seperti sebelum kirim");
  assert.equal(reverted.payments.length, 0, "catatan pembayaran dihapus");
  assert.equal(revertDelivery(reverted, order.id, c).ok, false, "tidak bisa dikembalikan dua kali");
});

test("pesanan batal bisa dibuka kembali", () => {
  const { s, c, productId, storeId } = setup();
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 1 }] }, c));
  const cancelled = unwrap(cancelOrder(state, order.id));
  const reopened = unwrap(reopenOrder(cancelled, order.id));
  assert.equal(reopened.orders.find((o) => o.id === order.id)?.status, "confirmed");
  assert.equal(reopenOrder(reopened, order.id).ok, false, "pesanan aktif tidak bisa dibuka kembali");
});

test("arsip produk menandai tanpa menghapus stok", () => {
  const { s, productId } = setup();
  const archived = unwrap(setProductArchived(s, productId, true));
  assert.equal(archived.products.find((p) => p.id === productId)?.archived, true);
  assert.equal(stockByProduct(archived).get(productId), 50, "stok tidak berubah saat diarsipkan");
  const active = unwrap(setProductArchived(archived, productId, false));
  assert.equal(active.products.find((p) => p.id === productId)?.archived, undefined);
});

test("hapus produk tanpa pesanan berhasil dan membawa pergerakan stoknya", () => {
  const { s, c, productId, storeId } = setup();
  const deleted = unwrap(deleteProduct(s, productId));
  assert.equal(deleted.products.some((p) => p.id === productId), false);
  assert.equal(deleted.movements.some((m) => m.productId === productId), false, "pergerakan stok ikut terhapus");
  const { state, order } = unwrap(createOrder(s, { storeId, deliveryDate: "2026-11-25", items: [{ productId, qtyDus: 1 }] }, c));
  assert.ok(order);
  const r = deleteProduct(state, productId);
  assert.equal(r.ok, false);
  assert.match(!r.ok ? r.error : "", /Arsipkan/);
});

test("hitung ulang stok menyimpan selisih", () => {
  const { s, c, productId } = setup(50);
  const after = unwrap(adjustStock(s, productId, 47, "", c));
  assert.equal(stockByProduct(after).get(productId), 47);
  assert.equal(after.movements.at(-1)?.qtyDus, -3);
  assert.equal(adjustStock(after, productId, 47, "", c).ok, false);
});
