"use client";

import type {
  AvailableVsPredictionItem,
  FinanceSummaryV2,
  MonthlyDemandV2,
  PaymentMethodItem,
  ProductOption,
  ProductRankingItem,
  ReceivablesAgingV2,
  SalesTrendV2,
  StockSummaryV2,
} from "./dashboard-v2";

export const DEMO_PRODUCTS: ProductOption[] = [
  { productId: "demo-1", productName: "Soda Gembira" },
  { productId: "demo-2", productName: "Ale Ale" },
  { productId: "demo-3", productName: "Teh Gelas" },
  { productId: "demo-4", productName: "Jelly Drink" },
  { productId: "demo-5", productName: "Kopi Susu" },
  { productId: "demo-6", productName: "Air Mineral" },
  { productId: "demo-7", productName: "Teh Botol" },
  { productId: "demo-8", productName: "Jus Jeruk" },
];

export const DEMO_STOCK_SUMMARY: StockSummaryV2["data"] = {
  totalDemandWeeklyDus: 550,
  prevWeeklyDemandDus: 521,
  demandDeltaPct: 5.47,
  predictedDemandNextWeekDus: 525,
  predictedDeltaPct: -5,
  totalWarehouseStockDus: 267,
  totalProductCount: 8,
  productsNeedRestock: 5,
};

const BASE_RANKING: ProductRankingItem[] = [
  { productId: "demo-1", productName: "Soda Gembira", soldDus: 300, rank: 1 },
  { productId: "demo-2", productName: "Ale Ale", soldDus: 278, rank: 2 },
  { productId: "demo-3", productName: "Teh Gelas", soldDus: 265, rank: 3 },
  { productId: "demo-4", productName: "Jelly Drink", soldDus: 201, rank: 4 },
  { productId: "demo-5", productName: "Kopi Susu", soldDus: 197, rank: 5 },
  { productId: "demo-6", productName: "Air Mineral", soldDus: 164, rank: 6 },
  { productId: "demo-7", productName: "Teh Botol", soldDus: 142, rank: 7 },
  { productId: "demo-8", productName: "Jus Jeruk", soldDus: 118, rank: 8 },
];

export function getDemoProductRanking(sort: "asc" | "desc"): ProductRankingItem[] {
  const sorted = [...BASE_RANKING].sort((a, b) =>
    sort === "asc" ? a.soldDus - b.soldDus : b.soldDus - a.soldDus,
  );
  return sorted.slice(0, 5).map((item, idx) => ({ ...item, rank: idx + 1 }));
}

const BASE_MONTHLY_SERIES = [182, 169, 193, 218, 274, 389, 416, 374, 312, 255, 188, 154];

export function getDemoMonthlyDemand(
  year: number,
  productId: string | null,
  month: number | null,
): MonthlyDemandV2 {
  const prodIdx = productId ? Math.max(0, DEMO_PRODUCTS.findIndex((p) => p.productId === productId)) : -1;
  const scale = prodIdx >= 0 ? Math.max(0.25, 0.55 - prodIdx * 0.05) : 1;
  const yearOffset = year === new Date().getFullYear() ? 1 : 0.88;

  const data = BASE_MONTHLY_SERIES.map((val, idx) => ({
    month: idx + 1,
    demandDus: Math.round(val * scale * yearOffset),
  }));

  let weeks: { week: string; demandDus: number }[] | null = null;
  if (month !== null) {
    const mVal = data[month - 1]?.demandDus ?? 389;
    const w1 = Math.round(mVal * 0.28);
    const w2 = Math.round(mVal * 0.26);
    const w3 = Math.round(mVal * 0.22);
    const w4 = Math.max(0, mVal - w1 - w2 - w3);
    weeks = [
      { week: "Minggu Ke-1", demandDus: w1 },
      { week: "Minggu Ke-2", demandDus: w2 },
      { week: "Minggu Ke-3", demandDus: w3 },
      { week: "Minggu Ke-4", demandDus: w4 },
    ];
  }

  return {
    data,
    weeks,
    meta: { productId, year, month, unit: "dus" },
  };
}

const BASE_PRED_ITEMS: { productId: string; productName: string; stock: number; pred1: number; min: number }[] = [
  { productId: "demo-1", productName: "Soda Gembira", stock: 83, pred1: 143, min: 20 },
  { productId: "demo-2", productName: "Ale Ale", stock: 100, pred1: 125, min: 20 },
  { productId: "demo-3", productName: "Teh Gelas", stock: 13, pred1: 75, min: 15 },
  { productId: "demo-4", productName: "Jelly Drink", stock: 95, pred1: 100, min: 15 },
  { productId: "demo-5", productName: "Kopi Susu", stock: 56, pred1: 70, min: 15 },
  { productId: "demo-6", productName: "Air Mineral", stock: 64, pred1: 58, min: 10 },
];

export function getDemoAvailableVsPrediction(
  horizonWeeks: 1 | 2,
  sortBy: "restock_priority" | "predicted_demand",
  productId: string | null,
): AvailableVsPredictionItem[] {
  const mult = horizonWeeks === 2 ? 1.9 : 1;
  const filtered = productId ? BASE_PRED_ITEMS.filter((i) => i.productId === productId) : BASE_PRED_ITEMS;
  const mapped: AvailableVsPredictionItem[] = filtered.map((i) => {
    const pred = Math.round(i.pred1 * mult);
    return {
      productId: i.productId,
      productName: i.productName,
      availableStockDus: i.stock,
      predictedDemandDus: pred,
      minStockDus: i.min,
      deficitDus: pred + i.min - i.stock,
      horizonWeeks,
      predictionStatus: "available",
    };
  });
  if (sortBy === "predicted_demand") {
    mapped.sort((a, b) => (b.predictedDemandDus ?? 0) - (a.predictedDemandDus ?? 0));
  } else {
    mapped.sort((a, b) => b.deficitDus - a.deficitDus);
  }
  return mapped.slice(0, 5);
}

export const DEMO_FINANCE_SUMMARY: FinanceSummaryV2["data"] = {
  salesThisWeekRp: 509_000,
  salesPrevWeekRp: 3_390_000,
  salesDeltaPct: -85,
  totalReceivablesRp: 1_600_000,
  unpaidStoreCount: 4,
};

const BASE_SALES_JUTA = [7.2, 6.8, 7.5, 8.1, 8.9, 10.2, 10.8, 10.1, 9.4, 10.5, 12.1, 14.3];

export function getDemoSalesTrend(
  year: number,
  storeType: "semua" | "agen" | "toko",
): SalesTrendV2["data"] {
  const factor = storeType === "agen" ? 0.65 : storeType === "toko" ? 0.35 : 1;
  const yearFactor = year === new Date().getFullYear() ? 1 : 0.85;
  return BASE_SALES_JUTA.map((juta, idx) => ({
    month: `${year}-${String(idx + 1).padStart(2, "0")}`,
    salesRp: Math.round(juta * 1_000_000 * factor * yearFactor),
  }));
}

export function getDemoReceivablesAging(
  bucketFilter: "semua" | "0-7" | "8-14" | "15+",
): ReceivablesAgingV2 {
  const data = [
    { bucket: "0-7", receivableRp: 750_000, paymentCount: 10 },
    { bucket: "8-14", receivableRp: 520_000, paymentCount: 6 },
    { bucket: "15+", receivableRp: 330_000, paymentCount: 5 },
  ];
  const topStores =
    bucketFilter === "semua"
      ? null
      : [
          { storeId: "s1", storeName: "Agen Sumber Rejeki", bonCount: 3, receivableRp: 450_000 },
          { storeId: "s2", storeName: "Agen Agus", bonCount: 3, receivableRp: 380_000 },
          { storeId: "s3", storeName: "Agen Minuman TSB", bonCount: 2, receivableRp: 290_000 },
          { storeId: "s4", storeName: "Agen Bu Evi", bonCount: 2, receivableRp: 240_000 },
          { storeId: "s5", storeName: "Duta Agen", bonCount: 1, receivableRp: 140_000 },
        ];
  return {
    data,
    topStores,
    meta: {
      asOfDate: "2026-12-10",
      startDate: null,
      endDate: null,
      bucketFilter: bucketFilter === "semua" ? null : bucketFilter,
    },
  };
}

export function getDemoPaymentMethods(
  groupBy: "day" | "week",
  storeType: "semua" | "agen" | "toko",
): PaymentMethodItem[] {
  const scale = storeType === "agen" ? 0.65 : storeType === "toko" ? 0.35 : 1;
  if (groupBy === "week") {
    const raw = [
      { period: "2026-11-16", cash: 18, bon: 7 },
      { period: "2026-11-23", cash: 20, bon: 9 },
      { period: "2026-11-30", cash: 16, bon: 11 },
      { period: "2026-12-07", cash: 23, bon: 8 },
    ];
    return raw.map((r) => ({
      period: r.period,
      cashCount: Math.max(1, Math.round(r.cash * scale)),
      bonCount: storeType === "toko" ? 0 : Math.max(1, Math.round(r.bon * scale)),
      cashAmountRp: r.cash * 250_000,
      bonAmountRp: r.bon * 300_000,
    }));
  }
  const rawDays = [
    { period: "2026-12-01", cash: 3, bon: 1 },
    { period: "2026-12-02", cash: 3, bon: 1 },
    { period: "2026-12-03", cash: 2, bon: 2 },
    { period: "2026-12-04", cash: 4, bon: 3 },
    { period: "2026-12-05", cash: 5, bon: 1 },
    { period: "2026-12-06", cash: 4, bon: 4 },
    { period: "2026-12-07", cash: 5, bon: 1 },
  ];
  return rawDays.map((r) => ({
    period: r.period,
    cashCount: Math.max(1, Math.round(r.cash * scale)),
    bonCount: storeType === "toko" ? 0 : Math.max(0, Math.round(r.bon * scale)),
    cashAmountRp: r.cash * 200_000,
    bonAmountRp: r.bon * 250_000,
  }));
}
