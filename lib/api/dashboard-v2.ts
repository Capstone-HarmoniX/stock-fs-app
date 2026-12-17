"use client";

import { api } from "./client";
import { listProducts } from "./products";

export interface ProductOption {
  productId: string;
  productName: string;
}

export interface StockSummaryV2 {
  data: {
    totalDemandWeeklyDus: number;
    prevWeeklyDemandDus: number;
    demandDeltaPct: number | null;
    predictedDemandNextWeekDus: number | null;
    predictedDeltaPct: number | null;
    totalWarehouseStockDus: number;
    totalProductCount: number;
    productsNeedRestock: number;
  };
  meta: {
    weekStart: string;
    weekEnd: string;
    timezone: string;
  };
}

export interface ProductRankingItem {
  productId: string;
  productName: string;
  soldDus: number;
  rank: number;
}

export interface ProductRankingV2 {
  data: ProductRankingItem[];
  meta: {
    startDate: string;
    endDate: string;
    sort: "asc" | "desc";
  };
}

export interface MonthlyDemandV2 {
  data: { month: number; demandDus: number }[];
  weeks: { week: string; demandDus: number }[] | null;
  meta: {
    productId: string | null;
    year: number;
    month: number | null;
    unit: string;
  };
}

export interface AvailableVsPredictionItem {
  productId: string;
  productName: string;
  availableStockDus: number;
  predictedDemandDus: number | null;
  minStockDus: number;
  deficitDus: number;
  horizonWeeks: number;
  predictionStatus: "available" | "unavailable";
}

export interface AvailableVsPredictionV2 {
  data: AvailableVsPredictionItem[];
  meta: {
    horizonWeeks: number;
    sortBy: "restock_priority" | "predicted_demand";
  };
}

export interface FinanceSummaryV2 {
  data: {
    salesThisWeekRp: number;
    salesPrevWeekRp: number;
    salesDeltaPct: number | null;
    totalReceivablesRp: number;
    unpaidStoreCount: number;
  };
  meta: {
    weekStart: string;
    weekEnd: string;
    timezone: string;
  };
}

export interface SalesTrendV2 {
  data: { month: string; salesRp: number }[];
  meta: {
    startDate: string;
    endDate: string;
    storeType: "semua" | "agen" | "toko";
  };
}

export interface PaymentMethodItem {
  period: string;
  cashAmountRp: number;
  bonAmountRp: number;
  cashCount: number;
  bonCount: number;
}

export interface PaymentMethodsV2 {
  data: PaymentMethodItem[];
  meta: {
    startDate: string;
    endDate: string;
    storeType: "semua" | "agen" | "toko";
    groupBy: "day" | "week" | "month";
  };
}

export interface ReceivablesAgingV2 {
  data: { bucket: string; receivableRp: number; paymentCount: number }[];
  topStores: { storeId: string; storeName: string; bonCount: number; receivableRp: number }[] | null;
  meta: {
    asOfDate: string;
    startDate: string | null;
    endDate: string | null;
    bucketFilter: string | null;
  };
}

export async function getProductOptions(signal?: AbortSignal): Promise<{ data: ProductOption[] }> {
  const { items } = await listProducts({ archived: false }, signal);
  return { data: items.map((p) => ({ productId: p.productId, productName: p.name })) };
}

export function getStockSummaryV2(signal?: AbortSignal) {
  return api.get<StockSummaryV2>("/dashboard/stock/summary", undefined, signal);
}

export function getProductRankingV2(
  params: { startDate: string; endDate: string; sort?: "asc" | "desc"; limit?: number },
  signal?: AbortSignal,
) {
  return api.get<ProductRankingV2>("/dashboard/stock/product-ranking", params, signal);
}

export function getMonthlyDemandV2(
  params: { year: number; productId?: string | null; month?: number | null },
  signal?: AbortSignal,
) {
  return api.get<MonthlyDemandV2>("/dashboard/stock/monthly-demand-heatmap", params, signal);
}

export function getAvailableVsPredictionV2(
  params: {
    horizonWeeks: 1 | 2;
    sortBy: "restock_priority" | "predicted_demand";
    limit?: number;
    productId?: string | null;
  },
  signal?: AbortSignal,
) {
  return api.get<AvailableVsPredictionV2>("/dashboard/stock/available-vs-prediction", params, signal);
}

export function getFinanceSummaryV2(signal?: AbortSignal) {
  return api.get<FinanceSummaryV2>("/dashboard/finance/summary", undefined, signal);
}

export function getSalesTrendV2(
  params: { startDate: string; endDate: string; storeType: "semua" | "agen" | "toko" },
  signal?: AbortSignal,
) {
  return api.get<SalesTrendV2>("/dashboard/finance/sales-trend", params, signal);
}

export function getPaymentMethodsV2(
  params: {
    startDate: string;
    endDate: string;
    storeType: "semua" | "agen" | "toko";
    groupBy: "day" | "week" | "month";
  },
  signal?: AbortSignal,
) {
  return api.get<PaymentMethodsV2>("/dashboard/finance/payment-methods", params, signal);
}

export function getReceivablesAgingV2(
  params: { startDate?: string; endDate?: string; bucketFilter?: string },
  signal?: AbortSignal,
) {
  return api.get<ReceivablesAgingV2>("/dashboard/finance/receivables/aging", params, signal);
}
