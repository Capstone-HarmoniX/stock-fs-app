import { and, asc, count, eq, gte, lte, ne, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Ctx } from "../route";
import { addDays, mondayOf } from "../time";
import { allProducts } from "./catalog";
import { ci, num, today } from "./common";
import { ordersByIds } from "./orders";
import { totalBonRp } from "./payments";

const { dailySales, products, categories, orders, orderItems, paymentBalances } = schema;

export interface DashboardFilter {
  from?: string;
  to?: string;
  category?: string;
}

/** 3.12. Team v1.2 fields first, then the home-screen extras. */
export async function dashboardSummary(ctx: Ctx, f: DashboardFilter) {
  const db = getDb();
  const d = today(ctx);
  const to = f.to ?? d;
  const from = f.from ?? addDays(to, -29);
  const cat: SQL | undefined = f.category ? ci(categories.name, f.category) : undefined;

  // Daily sales per product from `from - 13` days (covers last-7 / prev-7) and 6 weeks back.
  const firstWeek = addDays(mondayOf(d), -35);
  const salesFrom = [from, firstWeek, addDays(d, -13)].sort()[0];
  // Orders in the period (not cancelled); with a category, only orders that contain one.
  const orderConds: SQL[] = [gte(orders.orderDate, from), lte(orders.orderDate, to), ne(orders.status, "dibatalkan")];
  if (f.category) {
    orderConds.push(sql`exists (select 1 from ${orderItems} oi join ${products} p on p.id = oi.product_id join ${categories} c on c.id = p.category_id
      where oi.order_id = "orders"."id" and lower(btrim(c.name)) = lower(btrim(${f.category})))`);
  }

  // One parallel batch: each round trip to the pooler costs ~0.5 s from far away.
  const [salesRows, productList, [{ totalOrders }], [{ pending }], [{ overdue }], [next], totalBon, [{ bonStores }]] = await Promise.all([
    db
      .select({ productId: dailySales.productId, name: products.name, date: dailySales.date, soldDus: dailySales.soldDus, salesRp: dailySales.salesRp })
      .from(dailySales)
      .innerJoin(products, eq(products.id, dailySales.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(gte(dailySales.date, salesFrom), lte(dailySales.date, to > d ? to : d), cat)),
    allProducts(db, f.category),
    db.select({ totalOrders: count() }).from(orders).where(and(...orderConds)),
    db.select({ pending: count() }).from(orders).where(eq(orders.status, "dipesan")),
    db.select({ overdue: count() }).from(orders).where(and(eq(orders.status, "dipesan"), sql`${orders.scheduledDeliveryDate} < ${d}`)),
    db
      .select({ date: orders.scheduledDeliveryDate })
      .from(orders)
      .where(and(eq(orders.status, "dipesan"), gte(orders.scheduledDeliveryDate, d)))
      .orderBy(asc(orders.scheduledDeliveryDate))
      .limit(1),
    totalBonRp(db),
    db
      .select({ bonStores: sql<number>`count(distinct ${paymentBalances.storeId})`.mapWith(Number) })
      .from(paymentBalances)
      .where(sql`${paymentBalances.remainingRp} > 0`),
  ]);

  const inPeriod = salesRows.filter((r) => r.date >= from && r.date <= to);
  const byProduct = new Map<string, { productId: string; productName: string; soldDus: number }>();
  const byDate = new Map<string, { date: string; soldDus: number; salesRp: number }>();
  for (const r of inPeriod) {
    const p = byProduct.get(r.productId) ?? { productId: r.productId, productName: r.name, soldDus: 0 };
    p.soldDus += r.soldDus;
    byProduct.set(r.productId, p);
    const t = byDate.get(r.date) ?? { date: r.date, soldDus: 0, salesRp: 0 };
    t.soldDus += r.soldDus;
    t.salesRp += num(r.salesRp);
    byDate.set(r.date, t);
  }

  const sumRp = (a: string, b: string) => salesRows.filter((r) => r.date >= a && r.date <= b).reduce((s, r) => s + num(r.salesRp), 0);
  const thisMonday = mondayOf(d);
  const weeklySalesRp = Array.from({ length: 6 }, (_, i) => {
    const weekStart = addDays(thisMonday, -7 * (5 - i));
    return { weekStart, totalRp: sumRp(weekStart, addDays(weekStart, 6)), current: i === 5 };
  });

  const nextDelivery = next?.date
    ? {
        date: next.date,
        orders: await ordersByIds(db, and(eq(orders.status, "dipesan"), eq(orders.scheduledDeliveryDate, next.date)), [asc(orders.createdAt)]),
      }
    : null;

  const lowStock = productList.filter((p) => p.lowStock);
  return {
    totalOrders: num(totalOrders),
    totalSoldDus: inPeriod.reduce((s, r) => s + r.soldDus, 0),
    totalBonRp: totalBon,
    lowStockCount: lowStock.length,
    salesByProduct: [...byProduct.values()].sort((a, b) => b.soldDus - a.soldDus),
    stockByProduct: productList.map((p) => ({ productId: p.productId, productName: p.name, stockDus: p.stockDus, minStockDus: p.minStockDus })),
    salesTrend: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    // v1.3 extras
    from,
    to,
    totalStockDus: productList.reduce((s, p) => s + p.stockDus, 0),
    productCount: productList.length,
    salesRp: inPeriod.reduce((s, r) => s + num(r.salesRp), 0),
    salesLast7DaysRp: sumRp(addDays(d, -6), d),
    salesPrev7DaysRp: sumRp(addDays(d, -13), addDays(d, -7)),
    weeklySalesRp,
    pendingDeliveries: num(pending),
    overdueDeliveries: num(overdue),
    nextDelivery,
    bonStoreCount: bonStores,
    lowStock,
  };
}
