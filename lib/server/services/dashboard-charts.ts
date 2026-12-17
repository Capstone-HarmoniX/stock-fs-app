import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { badFormat, notFound } from "../http";
import type { Ctx } from "../route";
import { addDays, daysBetween, mondayOf } from "../time";
import { forecastWeekly } from "./ai";
import { allProducts } from "./catalog";
import { today } from "./common";

const { dailySales, orderItems, orders, paymentBalances, payments, products, stores } = schema;

const TIMEZONE = "Asia/Jakarta";
const MAX_RANGE_DAYS = 1100;
const FORECAST_HISTORY_WEEKS = 4;

export const STORE_TYPES = ["semua", "agen", "toko"] as const;
export const GROUP_BY = ["day", "week", "month"] as const;
export const SORTS = ["asc", "desc"] as const;
export const PREDICTION_SORTS = ["restock_priority", "predicted_demand"] as const;

type StoreType = (typeof STORE_TYPES)[number];
type GroupBy = (typeof GROUP_BY)[number];

interface Range {
  startDate: string;
  endDate: string;
}

const sumInt = (value: SQL | unknown) => sql<number>`coalesce(sum(${value}), 0)`.mapWith(Number);
const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
const ofStoreType = (type: StoreType) => (type === "semua" ? undefined : eq(stores.type, type));

/** Null when there is no earlier value to compare with. */
function deltaPct(current: number, previous: number): number | null {
  return previous > 0 ? Math.round(((current - previous) / previous) * 10_000) / 100 : null;
}

function checkRange({ startDate, endDate }: Range) {
  if (endDate < startDate || daysBetween(startDate, endDate) > MAX_RANGE_DAYS) throw badFormat("endDate");
}

/** The last 7 days and the 7 before them, so a half-finished week is never compared with a full one. */
function rollingWeeks(d: string) {
  return { weekStart: addDays(d, -6), weekEnd: d, prevStart: addDays(d, -13), prevEnd: addDays(d, -7) };
}

/* Demand = dus ordered (not cancelled) by order date. Sales = dus delivered by delivery date. */

/** Demand per product for the next calendar week(s), or null when the AI service can't answer. */
async function predictedDemand(ctx: Ctx, productIds: string[], horizonWeeks: 1 | 2): Promise<Map<string, number> | null> {
  if (!productIds.length) return null;
  const thisMonday = mondayOf(today(ctx));
  const historyStart = addDays(thisMonday, -7 * FORECAST_HISTORY_WEEKS);
  const historyWeekEnd = addDays(thisMonday, -1);
  const week = sql<number>`((${orders.orderDate} - ${historyStart}::date) / 7)`.mapWith(Number);
  const rows = await getDb()
    .select({ productId: orderItems.productId, week, dus: sumInt(orderItems.qtyDus) })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        inArray(orderItems.productId, productIds),
        ne(orders.status, "dibatalkan"),
        gte(orders.orderDate, historyStart),
        lte(orders.orderDate, historyWeekEnd),
      ),
    )
    .groupBy(orderItems.productId, sql`2`);

  const history = new Map(productIds.map((id) => [id, Array<number>(FORECAST_HISTORY_WEEKS).fill(0)]));
  for (const r of rows) history.get(r.productId)![r.week] = r.dus;
  return forecastWeekly({
    historyWeekEnd,
    forecastWeekStart: addDays(thisMonday, 7),
    horizonWeeks,
    products: productIds.map((productId) => ({ productId, weeklyDemandDus: history.get(productId)! })),
  });
}

export async function stockSummary(ctx: Ctx) {
  const db = getDb();
  const w = rollingWeeks(today(ctx));
  const inWeek = sql`${orders.orderDate} >= ${w.weekStart}`;
  const [list, [demand]] = await Promise.all([
    allProducts(db),
    db
      .select({
        current: sql<number>`coalesce(sum(${orderItems.qtyDus}) filter (where ${inWeek}), 0)`.mapWith(Number),
        previous: sql<number>`coalesce(sum(${orderItems.qtyDus}) filter (where not ${inWeek}), 0)`.mapWith(Number),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(ne(orders.status, "dibatalkan"), gte(orders.orderDate, w.prevStart), lte(orders.orderDate, w.weekEnd))),
  ]);
  const active = list.filter((p) => !p.archived);
  const forecast = await predictedDemand(ctx, active.map((p) => p.productId), 1);
  const predicted = forecast && [...forecast.values()].reduce((s, dus) => s + dus, 0);
  return {
    data: {
      totalDemandWeeklyDus: demand.current,
      prevWeeklyDemandDus: demand.previous,
      demandDeltaPct: deltaPct(demand.current, demand.previous),
      predictedDemandNextWeekDus: predicted,
      predictedDeltaPct: predicted === null ? null : deltaPct(predicted, demand.current),
      totalWarehouseStockDus: active.reduce((s, p) => s + p.stockDus, 0),
      totalProductCount: active.length,
      productsNeedRestock: active.filter((p) => p.lowStock).length,
    },
    meta: { weekStart: w.weekStart, weekEnd: w.weekEnd, timezone: TIMEZONE },
  };
}

export async function productRanking(f: Range & { sort: (typeof SORTS)[number]; limit: number }) {
  checkRange(f);
  const sold = sumInt(dailySales.soldDus);
  const rows = await getDb()
    .select({ productId: products.id, productName: products.name, soldDus: sold })
    .from(products)
    .leftJoin(dailySales, and(eq(dailySales.productId, products.id), gte(dailySales.date, f.startDate), lte(dailySales.date, f.endDate)))
    .where(eq(products.archived, false))
    .groupBy(products.id)
    .orderBy(f.sort === "asc" ? asc(sold) : desc(sold), asc(products.name));
  // "Terendah" must show products that sold nothing, but only when something sold at all.
  const anySold = rows.some((r) => r.soldDus > 0);
  const ranked = f.sort === "asc" && anySold ? rows : rows.filter((r) => r.soldDus > 0);
  return {
    data: ranked.slice(0, f.limit).map((r, i) => ({ ...r, rank: i + 1 })),
    meta: { startDate: f.startDate, endDate: f.endDate, sort: f.sort },
  };
}

export async function monthlyDemand(f: { year: number; month?: number; productId?: string }) {
  const db = getDb();
  if (f.productId) {
    const [found] = await db.select({ id: products.id }).from(products).where(eq(products.id, f.productId));
    if (!found) throw notFound("Produk");
  }
  const rows = await db
    .select({ date: orders.orderDate, dus: sumInt(orderItems.qtyDus) })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        ne(orders.status, "dibatalkan"),
        gte(orders.orderDate, `${f.year}-01-01`),
        lte(orders.orderDate, `${f.year}-12-31`),
        f.productId ? eq(orderItems.productId, f.productId) : undefined,
      ),
    )
    .groupBy(orders.orderDate);

  const data = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, demandDus: 0 }));
  for (const r of rows) data[Number(r.date.slice(5, 7)) - 1].demandDus += r.dus;

  let weeks: { week: string; demandDus: number }[] | null = null;
  if (f.month) {
    const days = Number(monthEnd(f.year, f.month).slice(8));
    weeks = Array.from({ length: Math.ceil(days / 7) }, (_, i) => ({ week: `Minggu Ke-${i + 1}`, demandDus: 0 }));
    for (const r of rows) {
      if (Number(r.date.slice(5, 7)) === f.month) weeks[Math.floor((Number(r.date.slice(8)) - 1) / 7)].demandDus += r.dus;
    }
  }
  return { data, weeks, meta: { productId: f.productId ?? null, year: f.year, month: f.month ?? null, unit: "dus" } };
}

export async function availableVsPrediction(
  ctx: Ctx,
  f: { horizonWeeks: 1 | 2; sortBy: (typeof PREDICTION_SORTS)[number]; limit: number; productId?: string },
) {
  const list = (await allProducts()).filter((p) => !p.archived && (!f.productId || p.productId === f.productId));
  if (f.productId && !list.length) throw notFound("Produk");
  const forecast = await predictedDemand(ctx, list.map((p) => p.productId), f.horizonWeeks);
  const items = list.map((p) => {
    const predictedDemandDus = forecast?.get(p.productId) ?? null;
    return {
      productId: p.productId,
      productName: p.name,
      availableStockDus: p.stockDus,
      predictedDemandDus,
      minStockDus: p.minStockDus,
      deficitDus: (predictedDemandDus ?? 0) + p.minStockDus - p.stockDus,
      horizonWeeks: f.horizonWeeks,
      predictionStatus: predictedDemandDus === null ? ("unavailable" as const) : ("available" as const),
    };
  });
  items.sort((a, b) =>
    f.sortBy === "predicted_demand"
      ? (b.predictedDemandDus ?? 0) - (a.predictedDemandDus ?? 0) || b.deficitDus - a.deficitDus
      : b.deficitDus - a.deficitDus,
  );
  return { data: items.slice(0, f.limit), meta: { horizonWeeks: f.horizonWeeks, sortBy: f.sortBy } };
}

export async function financeSummary(ctx: Ctx) {
  const db = getDb();
  const w = rollingWeeks(today(ctx));
  const inWeek = sql`${dailySales.date} >= ${w.weekStart}`;
  const [[sales], [bon]] = await Promise.all([
    db
      .select({
        current: sql<number>`coalesce(sum(${dailySales.salesRp}) filter (where ${inWeek}), 0)`.mapWith(Number),
        previous: sql<number>`coalesce(sum(${dailySales.salesRp}) filter (where not ${inWeek}), 0)`.mapWith(Number),
      })
      .from(dailySales)
      .where(and(gte(dailySales.date, w.prevStart), lte(dailySales.date, w.weekEnd))),
    db
      .select({
        total: sumInt(paymentBalances.remainingRp),
        storeCount: sql<number>`count(distinct ${paymentBalances.storeId})`.mapWith(Number),
      })
      .from(paymentBalances)
      .where(sql`${paymentBalances.remainingRp} > 0`),
  ]);
  return {
    data: {
      salesThisWeekRp: sales.current,
      salesPrevWeekRp: sales.previous,
      salesDeltaPct: deltaPct(sales.current, sales.previous),
      totalReceivablesRp: bon.total,
      unpaidStoreCount: bon.storeCount,
    },
    meta: { weekStart: w.weekStart, weekEnd: w.weekEnd, timezone: TIMEZONE },
  };
}

/** First day of every day / week / month that touches the range. */
function periodsIn({ startDate, endDate }: Range, groupBy: GroupBy): string[] {
  const out: string[] = [];
  if (groupBy === "month") {
    for (let m = `${startDate.slice(0, 7)}-01`; m <= endDate; m = addDays(monthEnd(Number(m.slice(0, 4)), Number(m.slice(5, 7))), 1)) out.push(m);
    return out;
  }
  const step = groupBy === "week" ? 7 : 1;
  for (let d = groupBy === "week" ? mondayOf(startDate) : startDate; d <= endDate; d = addDays(d, step)) out.push(d);
  return out;
}

function periodOf(date: string, groupBy: GroupBy): string {
  if (groupBy === "month") return `${date.slice(0, 7)}-01`;
  return groupBy === "week" ? mondayOf(date) : date;
}

export async function salesTrend(f: Range & { storeType: StoreType }) {
  checkRange(f);
  const month = sql<string>`to_char(${orders.deliveredDate}, 'YYYY-MM')`;
  const rows = await getDb()
    .select({ month, salesRp: sql<number>`sum(${orderItems.qtyDus}::bigint * ${orderItems.pricePerDusRp})`.mapWith(Number) })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(and(eq(orders.status, "dikirim"), gte(orders.deliveredDate, f.startDate), lte(orders.deliveredDate, f.endDate), ofStoreType(f.storeType)))
    .groupBy(sql`1`);
  const byMonth = new Map(rows.map((r) => [r.month, r.salesRp]));
  return {
    data: periodsIn(f, "month").map((p) => ({ month: p.slice(0, 7), salesRp: byMonth.get(p.slice(0, 7)) ?? 0 })),
    meta: { startDate: f.startDate, endDate: f.endDate, storeType: f.storeType },
  };
}

export async function paymentMethods(f: Range & { storeType: StoreType; groupBy: GroupBy }) {
  checkRange(f);
  const rows = await getDb()
    .select({
      date: orders.orderDate,
      method: payments.method,
      amountRp: sumInt(payments.amountRp),
      count: sql<number>`count(*)`.mapWith(Number),
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .innerJoin(stores, eq(stores.id, payments.storeId))
    .where(and(isNull(payments.voidedAt), gte(orders.orderDate, f.startDate), lte(orders.orderDate, f.endDate), ofStoreType(f.storeType)))
    .groupBy(orders.orderDate, payments.method);

  const byPeriod = new Map(
    periodsIn(f, f.groupBy).map((period) => [period, { period, cashAmountRp: 0, bonAmountRp: 0, cashCount: 0, bonCount: 0 }]),
  );
  for (const r of rows) {
    const p = byPeriod.get(periodOf(r.date, f.groupBy))!;
    if (r.method === "cash") {
      p.cashAmountRp += r.amountRp;
      p.cashCount += r.count;
    } else {
      p.bonAmountRp += r.amountRp;
      p.bonCount += r.count;
    }
  }
  return {
    data: [...byPeriod.values()],
    meta: { startDate: f.startDate, endDate: f.endDate, storeType: f.storeType, groupBy: f.groupBy },
  };
}

export const AGE_BUCKETS = ["0-7", "8-14", "15+"] as const;
type AgeBucket = (typeof AGE_BUCKETS)[number];

/** Same age as the bon list: whole days since the order date. */
function bucketOf(ageDays: number): AgeBucket {
  if (ageDays <= 7) return "0-7";
  return ageDays <= 14 ? "8-14" : "15+";
}

export async function receivablesAging(ctx: Ctx, f: { startDate?: string; endDate?: string; bucketFilter?: AgeBucket }) {
  if (f.startDate && f.endDate && f.endDate < f.startDate) throw badFormat("endDate");
  const d = today(ctx);
  const rows = await getDb()
    .select({ storeId: stores.id, storeName: stores.name, orderDate: orders.orderDate, remainingRp: paymentBalances.remainingRp })
    .from(paymentBalances)
    .innerJoin(orders, eq(orders.id, paymentBalances.orderId))
    .innerJoin(stores, eq(stores.id, paymentBalances.storeId))
    .where(
      and(
        sql`${paymentBalances.remainingRp} > 0`,
        f.startDate ? gte(orders.orderDate, f.startDate) : undefined,
        f.endDate ? lte(orders.orderDate, f.endDate) : undefined,
      ),
    );

  const buckets = new Map(AGE_BUCKETS.map((bucket) => [bucket, { bucket, receivableRp: 0, paymentCount: 0 }]));
  const byStore = new Map<string, { storeId: string; storeName: string; bonCount: number; receivableRp: number }>();
  for (const r of rows) {
    const remaining = Number(r.remainingRp);
    const bucket = buckets.get(bucketOf(daysBetween(r.orderDate, d)))!;
    bucket.receivableRp += remaining;
    bucket.paymentCount += 1;
    if (bucket.bucket !== f.bucketFilter) continue;
    const s = byStore.get(r.storeId) ?? { storeId: r.storeId, storeName: r.storeName, bonCount: 0, receivableRp: 0 };
    s.bonCount += 1;
    s.receivableRp += remaining;
    byStore.set(r.storeId, s);
  }
  return {
    data: [...buckets.values()],
    topStores: f.bucketFilter
      ? [...byStore.values()].sort((a, b) => b.bonCount - a.bonCount || b.receivableRp - a.receivableRp).slice(0, 5)
      : null,
    meta: { asOfDate: d, startDate: f.startDate ?? null, endDate: f.endDate ?? null, bucketFilter: f.bucketFilter ?? null },
  };
}
