import { and, asc, eq, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { ApiError, CODES } from "./http";
import type { Ctx } from "./route";
import { createProduct, currentStock, stockIn } from "./services/catalog";
import { cancelOrder, createOrder, deliverOrder } from "./services/orders";
import { payPart } from "./services/payments";
import { createStore } from "./services/stores";
import { addDays, daysBetween, jakartaAt, jakartaDate, weekday } from "./time";

/* Port of lib/seed.ts: six weeks of realistic history written through the same
   services as the API, so the seed also exercises every business rule.
   Wipes all business data (profiles are kept). Never run in production. */

// Size is part of the name (team contract v1.2; the product has no size field).
const PRODUCTS = [
  { name: "Teh Gelas Melati 180 ml", category: "Teh", pricePerDusRp: 21000, minStockDus: 20 },
  { name: "Teh Gelas Apel 180 ml", category: "Teh", pricePerDusRp: 21000, minStockDus: 10 },
  { name: "Minuman Jeruk 150 ml", category: "Jus", pricePerDusRp: 18000, minStockDus: 15 },
  { name: "Minuman Leci 150 ml", category: "Jus", pricePerDusRp: 18500, minStockDus: 10 },
  { name: "Air Mineral Gelas 220 ml", category: "Air mineral", pricePerDusRp: 19000, minStockDus: 25 },
  { name: "Jelly Drink Anggur 150 ml", category: "Jelly", pricePerDusRp: 23000, minStockDus: 10 },
  { name: "Kopi Susu Gelas 160 ml", category: "Kopi", pricePerDusRp: 26000, minStockDus: 8 },
  { name: "Minuman Soda Gembira 180 ml", category: "Soda", pricePerDusRp: 24000, minStockDus: 8 },
];
const OPENING = [60, 30, 45, 25, 80, 20, 18, 15];

const STORES = [
  { name: "Toko Madura Pak Slamet", area: "Jl. Kenanga", phone: "0812-0000-1101" },
  { name: "Toko Madura Bu Siti", area: "Pasar Baru", phone: "0812-0000-1102" },
  { name: "Agen Minuman Sumber Rejeki", area: "Jl. Raya Timur", phone: "0812-0000-1103", type: "agen" as const },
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

export async function wipeBusinessData() {
  await getDb().execute(sql`
    truncate table imports, chat_messages, chat_sessions, audit_log, payment_entries, payments,
      stock_movements, order_items, orders, stores, products, categories restart identity cascade;
    alter sequence store_code_seq restart with 1;`);
}

export async function runSeed(opts: { ownerId: string; today?: Date; weeks?: number }) {
  if (process.env.NODE_ENV === "production") throw new Error("Seed is disabled in production.");
  const db = getDb();
  const todayStr = jakartaDate(opts.today ?? new Date());
  const at = (date: string, hour: number): Ctx => ({ userId: opts.ownerId, now: jakartaAt(date, hour) });
  const rand = rng(2026);
  const start = addDays(todayStr, -7 * (opts.weeks ?? 6));

  await wipeBusinessData();

  const productIds: string[] = [];
  for (const [i, p] of PRODUCTS.entries()) {
    const r = await createProduct(at(start, 7), p, OPENING[i]);
    productIds.push(r.productId);
  }
  const storeIds: string[] = [];
  const agen = new Set<string>();
  for (const s of STORES) {
    const { storeId, type } = await createStore(at(start, 7), s);
    storeIds.push(storeId);
    if (type === "agen") agen.add(storeId);
  }

  let orderCount = 0;
  for (let d = start; d < todayStr; d = addDays(d, 1)) {
    const day = weekday(d);

    // Monday: supplier delivery tops every product up to 4× its minimum.
    if (day === 1) {
      const lastTwoWeeks = daysBetween(d, todayStr) < 14;
      for (const [i, id] of productIds.entries()) {
        // The last three products stop being restocked so the demo shows low stock.
        if (lastTwoWeeks && i >= 5) continue;
        const qty = PRODUCTS[i].minStockDus * 4 - (await currentStock(db, id));
        if (qty > 0) await stockIn(at(d, 9), id, qty, "Kiriman supplier");
      }
    }

    // Monday / Thursday: stores order for Wednesday / Friday.
    if (day === 1 || day === 4) {
      const delivery = addDays(d, day === 1 ? 2 : 1);
      for (const storeId of storeIds) {
        if (rand() < 0.2) continue;
        const items = productIds.filter(() => rand() < 0.45).map((productId) => ({ productId, qtyDus: 2 + Math.floor(rand() * 7) }));
        if (!items.length) continue;
        // Draw for every store so the random sequence (and the rest of the demo) stays the same; toko pays lunas only.
        const draw = rand() < 0.55 ? "cash" : "bon";
        const paymentMethod = agen.has(storeId) ? draw : "cash";
        await createOrder(at(d, 11), { storeId, orderDate: d, scheduledDeliveryDate: delivery, paymentMethod, items });
        orderCount++;
      }
    }

    // Wednesday / Friday: deliver what's due; cancel when stock ran out.
    if (day === 3 || day === 5) {
      const due = await db
        .select({ id: schema.orders.id })
        .from(schema.orders)
        .where(and(eq(schema.orders.status, "dipesan"), eq(schema.orders.scheduledDeliveryDate, d)))
        .orderBy(asc(schema.orders.createdAt));
      for (const o of due) {
        try {
          await deliverOrder(at(d, 10), o.id, d);
        } catch (err) {
          if (!(err instanceof ApiError && err.code === CODES.INSUFFICIENT_STOCK)) throw err;
          await cancelOrder(at(d, 10), o.id);
        }
      }
    }

    // Afternoons: some stores pay their delivered bons, in full or half.
    const open = await db
      .select({ orderId: schema.paymentBalances.orderId, amount: schema.paymentBalances.amountRp, paid: schema.paymentBalances.paidRp, remaining: schema.paymentBalances.remainingRp })
      .from(schema.paymentBalances)
      .innerJoin(schema.orders, eq(schema.orders.id, schema.paymentBalances.orderId))
      .where(and(eq(schema.orders.status, "dikirim"), lt(schema.orders.deliveredDate, d), sql`${schema.paymentBalances.remainingRp} > 0`))
      .orderBy(asc(schema.orders.orderDate));
    for (const p of open) {
      const roll = rand();
      if (roll < 0.04) await payPart(at(d, 15), p.orderId, Number(p.remaining), d);
      else if (roll < 0.07 && Number(p.paid) === 0) await payPart(at(d, 15), p.orderId, Math.round(Number(p.amount) / 2 / 1000) * 1000, d);
    }
  }

  return { products: productIds.length, stores: storeIds.length, orders: orderCount };
}
