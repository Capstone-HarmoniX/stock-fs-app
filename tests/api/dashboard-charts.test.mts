/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed JSON from the API */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { aiOk, call, createUser, prepareDatabase, startFakeAi, tokenFor } from "./helpers.mts";

await prepareDatabase();

const BASE = "@/app/api/v1/dashboard";
const summary = await import(`${BASE}/stock/summary/route`);
const ranking = await import(`${BASE}/stock/product-ranking/route`);
const monthly = await import(`${BASE}/stock/monthly-demand-heatmap/route`);
const versus = await import(`${BASE}/stock/available-vs-prediction/route`);
const finance = await import(`${BASE}/finance/summary/route`);
const trend = await import(`${BASE}/finance/sales-trend/route`);
const methods = await import(`${BASE}/finance/payment-methods/route`);
const aging = await import(`${BASE}/finance/receivables/aging/route`);
const overview = await import(`${BASE}/summary/route`);
const products = await import("@/app/api/v1/products/route");
const orders = await import("@/app/api/v1/orders/route");
const receivables = await import("@/app/api/v1/receivables/route");
const { runSeed, wipeBusinessData } = await import("@/lib/server/seed");
const { addDays, jakartaDate, mondayOf } = await import("@/lib/server/time");
const { getDb } = await import("@/lib/db");

const today = jakartaDate(new Date());
const start = addDays(today, -100);
const sum = (rows: any[], key: string) => rows.reduce((s, r) => s + r[key], 0);

let token: string;
const get = async (route: any, query: Record<string, string | number> = {}) => {
  const r = await call(route.GET, { token, query });
  assert.equal(r.code, "00", r.message);
  return r.data;
};
const code = async (route: any, query: Record<string, string | number>) => (await call(route.GET, { token, query })).code;

before(async () => {
  const ownerId = await createUser("owner");
  token = await tokenFor(ownerId);
  await runSeed({ ownerId, weeks: 12 });
});

after(async () => {
  await wipeBusinessData();
  await (getDb() as unknown as { $client: { end: () => Promise<void> } }).$client.end();
});

describe("dashboard charts", () => {
  it("agree with the overview, order and bon endpoints", async () => {
    const all = await get(overview, { from: start, to: today });
    const rank = await get(ranking, { startDate: start, endDate: today, limit: 100 });
    assert.equal(sum(rank.data, "soldDus"), all.totalSoldDus);
    const sales = await get(trend, { startDate: start, endDate: today });
    assert.equal(sum(sales.data, "salesRp"), all.salesRp);

    const week = await get(finance);
    assert.equal(week.data.salesThisWeekRp, all.salesLast7DaysRp);
    assert.equal(week.data.salesPrevWeekRp, all.salesPrev7DaysRp);
    assert.equal(week.data.totalReceivablesRp, all.totalBonRp);

    const age = await get(aging);
    const bon = await get(receivables);
    assert.equal(sum(age.data, "receivableRp"), bon.totalBonRp);
    assert.equal(sum(age.data, "paymentCount"), bon.total);
    assert.equal(age.topStores, null);
    const top = await get(aging, { bucketFilter: "15+" });
    assert.equal(sum(top.topStores, "bonCount"), top.data.find((b: any) => b.bucket === "15+").paymentCount);

    for (const groupBy of ["day", "week", "month"]) {
      const pay = await get(methods, { startDate: start, endDate: today, groupBy });
      assert.equal(sum(pay.data, "cashCount") + sum(pay.data, "bonCount"), all.totalOrders, groupBy);
    }
  });

  it("splits sales and payments by store type", async () => {
    const range = { startDate: start, endDate: today };
    for (const [route, key] of [[trend, "salesRp"], [methods, "cashAmountRp"], [methods, "bonAmountRp"]] as const) {
      const [both, agen, toko] = await Promise.all(["semua", "agen", "toko"].map((storeType) => get(route, { ...range, storeType })));
      assert.equal(sum(agen.data, key) + sum(toko.data, key), sum(both.data, key));
    }
    const toko = await get(methods, { ...range, storeType: "toko" });
    assert.equal(sum(toko.data, "bonCount"), 0);
  });

  it("counts demand by order date and breaks a month into weeks", async () => {
    const year = Number(start.slice(0, 4));
    const month = Number(start.slice(5, 7)) + 1 > 12 ? 12 : Number(start.slice(5, 7)) + 1;
    const r = await get(monthly, { year, month });
    assert.equal(r.data.length, 12);
    assert.equal(sum(r.weeks, "demandDus"), r.data[month - 1].demandDus);
    const list = (await get(orders, { limit: 100 })).items.filter((o: any) => o.status !== "dibatalkan" && o.orderDate.startsWith(String(year)));
    assert.ok(sum(r.data, "demandDus") >= sum(list, "totalDus"));
    assert.equal((await get(monthly, { year })).weeks, null);
  });

  it("keeps stock numbers and drops the forecast when the AI service is down", async () => {
    process.env.AI_SERVICE_URL = "http://127.0.0.1:9";
    try {
      const s = await get(summary);
      assert.equal(s.data.predictedDemandNextWeekDus, null);
      assert.equal(s.data.predictedDeltaPct, null);
      const list = (await get(products, { limit: 100 })).items;
      assert.equal(s.data.totalWarehouseStockDus, sum(list, "stockDus"));
      assert.equal(s.data.productsNeedRestock, list.filter((p: any) => p.lowStock).length);
      const v = await get(versus);
      assert.equal(v.data.length, 5);
      assert.ok(v.data.every((p: any) => p.predictedDemandDus === null && p.predictionStatus === "unavailable"));
    } finally {
      delete process.env.AI_SERVICE_URL;
    }
  });

  it("sends four complete weeks to the weekly forecast and uses the answer", async () => {
    const ai = await startFakeAi((_path, body) =>
      aiOk({ predictions: body.products.map((p: any, i: number) => ({ productId: p.productId, predictedDemandDus: 10 + i })) }),
    );
    process.env.AI_SERVICE_URL = ai.url;
    try {
      const s = await get(summary);
      const sent = ai.calls[0];
      assert.equal(sent.path, "/api/v1/predict/stock/weekly");
      assert.equal(sent.body.historyWeekEnd, addDays(mondayOf(today), -1));
      assert.equal(sent.body.forecastWeekStart, addDays(mondayOf(today), 7));
      assert.ok(sent.body.products.every((p: any) => p.weeklyDemandDus.length === 4));
      const from = addDays(mondayOf(today), -28);
      const pay = await get(orders, { limit: 100 });
      const ordered = pay.items.filter((o: any) => o.status !== "dibatalkan" && o.orderDate >= from && o.orderDate < mondayOf(today));
      assert.equal(sent.body.products.flatMap((p: any) => p.weeklyDemandDus).reduce((a: number, b: number) => a + b, 0), sum(ordered, "totalDus"));
      assert.equal(s.data.predictedDemandNextWeekDus, 8 * 10 + 28);

      const v = await get(versus, { horizonWeeks: 2, sortBy: "predicted_demand" });
      assert.equal(ai.calls[1].body.horizonWeeks, 2);
      assert.deepEqual(v.data.map((p: any) => p.predictedDemandDus), [17, 16, 15, 14, 13]);
    } finally {
      await ai.close();
      delete process.env.AI_SERVICE_URL;
    }
  });

  it("rejects bad queries and requires a token", async () => {
    assert.equal(await code(ranking, {}), "11");
    assert.equal(await code(ranking, { startDate: today, endDate: start }), "12");
    assert.equal(await code(trend, { startDate: "2000-01-01", endDate: today }), "12");
    assert.equal(await code(versus, { horizonWeeks: 3 }), "12");
    assert.equal(await code(monthly, { year: 2026, productId: crypto.randomUUID() }), "13");
    assert.equal((await call(summary.GET, {})).code, "18");
  });
});
