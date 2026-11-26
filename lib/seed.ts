import {
  addProduct,
  addStockIn,
  cancelOrder,
  addStore,
  createOrder,
  deliverOrder,
  recordPayment,
  stockByProduct,
  type Ctx,
} from "./domain";
import { toISODate } from "./format";
import type { AppState, Result } from "./types";

const PRODUCTS = [
  { name: "Teh Gelas Melati", size: "180 ml", category: "Teh", unitsPerDus: 24, pricePerDus: 21000, minStockDus: 20 },
  { name: "Teh Gelas Apel", size: "180 ml", category: "Teh", unitsPerDus: 24, pricePerDus: 21000, minStockDus: 10 },
  { name: "Minuman Jeruk", size: "150 ml", category: "Jus", unitsPerDus: 24, pricePerDus: 18000, minStockDus: 15 },
  { name: "Minuman Leci", size: "150 ml", category: "Jus", unitsPerDus: 24, pricePerDus: 18500, minStockDus: 10 },
  { name: "Air Mineral Gelas", size: "220 ml", category: "Air mineral", unitsPerDus: 48, pricePerDus: 19000, minStockDus: 25 },
  { name: "Jelly Drink Anggur", size: "150 ml", category: "Jelly", unitsPerDus: 24, pricePerDus: 23000, minStockDus: 10 },
  { name: "Kopi Susu Gelas", size: "160 ml", category: "Kopi", unitsPerDus: 24, pricePerDus: 26000, minStockDus: 8 },
  { name: "Minuman Soda Gembira", size: "180 ml", category: "Soda", unitsPerDus: 24, pricePerDus: 24000, minStockDus: 8 },
];
const OPENING = [60, 30, 45, 25, 80, 20, 18, 15];

const STORES = [
  { name: "Toko Madura Pak Slamet", area: "Jl. Kenanga", phone: "0812-0000-1101" },
  { name: "Toko Madura Bu Siti", area: "Pasar Baru", phone: "0812-0000-1102" },
  { name: "Agen Minuman Sumber Rejeki", area: "Jl. Raya Timur", phone: "0812-0000-1103" },
  { name: "Toko Madura H. Rofi'i", area: "Perumahan Griya", phone: "0812-0000-1104" },
  { name: "Warung Barokah", area: "Gang Melati" },
  { name: "Toko Madura Cak Mat", area: "Jl. Pahlawan", phone: "0812-0000-1106" },
];

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function must<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`Seed gagal: ${r.error}`);
  return r.value;
}

export function buildSeed(today: Date = new Date()): AppState {
  let n = 0;
  const id = () => `seed-${(++n).toString(36)}`;
  const at = (d: Date, hour: number): Ctx => ({ id, now: new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).toISOString() });
  const rand = rng(2026);

  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 42);
  let s: AppState = { products: [], movements: [], stores: [], orders: [], payments: [] };
  PRODUCTS.forEach((p, i) => { s = must(addProduct(s, p, OPENING[i], at(start, 7))); });
  for (const store of STORES) s = must(addStore(s, store, at(start, 7))).state;

  // Each Monday: stock arrives. Each Mon/Thu: orders for Wed/Fri. Each Wed/Fri: deliver.
  for (let d = new Date(start); d < today; d.setDate(d.getDate() + 1)) {
    const day = d.getDay();
    if (day === 1) {
      const lastTwoWeeks = today.getTime() - d.getTime() < 14 * 86_400_000;
      const stock = stockByProduct(s);
      s.products.forEach((p, i) => {
        // The last three products stop being restocked so the demo shows low stock.
        if (lastTwoWeeks && i >= 5) return;
        const qty = p.minStockDus * 4 - (stock.get(p.id) ?? 0);
        if (qty > 0) s = must(addStockIn(s, p.id, qty, "Kiriman supplier", at(d, 9)));
      });
    }
    if (day === 1 || day === 4) {
      const delivery = new Date(d);
      delivery.setDate(d.getDate() + (day === 1 ? 2 : 1));
      for (const store of s.stores) {
        if (rand() < 0.2) continue;
        const items = s.products
          .filter(() => rand() < 0.45)
          .map((p) => ({ productId: p.id, qtyDus: 2 + Math.floor(rand() * 7) }));
        if (items.length === 0) continue;
        s = must(createOrder(s, { storeId: store.id, deliveryDate: toISODate(delivery), items }, at(d, 11))).state;
      }
    }
    if (day === 3 || day === 5) {
      const due = s.orders.filter((o) => o.status === "confirmed" && o.deliveryDate === toISODate(d));
      for (const o of due) {
        const r = deliverOrder(s, o.id, rand() < 0.55 ? "cash" : "bon", at(d, 10));
        s = r.ok ? r.value : must(cancelOrder(s, o.id));
      }
    }
    for (const p of s.payments) {
      const paid = p.entries.reduce((a, e) => a + e.amount, 0);
      if (p.method !== "bon" || paid >= p.amount || p.createdAt >= at(d, 0).now) continue;
      const roll = rand();
      if (roll < 0.04) s = must(recordPayment(s, p.id, p.amount - paid, at(d, 15)));
      else if (roll < 0.07 && paid === 0) s = must(recordPayment(s, p.id, Math.round(p.amount / 2 / 1000) * 1000, at(d, 15)));
    }
  }
  return s;
}
