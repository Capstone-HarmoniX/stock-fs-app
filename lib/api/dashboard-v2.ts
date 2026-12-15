"use client";

import { ApiError } from "./client";
import { clearSession, getSession, saveSession, sessionFromAuth, type ApiUser } from "./session";

const AI_BASE = (process.env.NEXT_PUBLIC_AI_SERVICE_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const REFRESH_SKEW_MS = 60_000;

interface AuthRefreshResponse {
  responseCode: string;
  data: {
    token: string;
    expiresIn: number;
    refreshToken: string;
    user: ApiUser;
  } | null;
}

let refreshing: Promise<string | null> | null = null;

async function refreshToken(): Promise<string | null> {
  const session = getSession();
  if (!session?.refreshToken) return null;
  try {
    const res = await fetch("/api/v1/auth/refresh", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
    const body = (await res.json()) as AuthRefreshResponse;
    if (body.responseCode !== "00" || !body.data) return null;
    const next = sessionFromAuth(body.data);
    saveSession(next);
    return next.token;
  } catch {
    return null;
  }
}

function refreshOnce(): Promise<string | null> {
  refreshing ??= refreshToken().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

function buildAiUrl(path: string, query?: Record<string, string | number | undefined | null>): string {
  const url = `${AI_BASE}/api/v1/v2/dashboard${path.startsWith("/") ? path : `/${path}`}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function aiGet<T>(
  path: string,
  query?: Record<string, string | number | undefined | null>,
  signal?: AbortSignal,
): Promise<T> {
  const session = getSession();
  let token = session?.token ?? null;
  if (session && session.expiresAt - Date.now() <= REFRESH_SKEW_MS) {
    token = (await refreshOnce()) ?? token;
  }

  const doFetch = async (bearer: string | null) => {
    try {
      return await fetch(buildAiUrl(path, query), {
        method: "GET",
        headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
        signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      throw new ApiError("99", "Tidak bisa terhubung ke layanan dashboard AI.", 0);
    }
  };

  let res = await doFetch(token);
  if (res.status === 401) {
    const renewed = await refreshOnce();
    if (renewed) {
      res = await doFetch(renewed);
    } else {
      clearSession();
    }
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new ApiError("99", "Respons layanan dashboard tidak valid.", res.status);
  }

  if (!res.ok) {
    const errObj = (json as { error?: { code?: string; message?: string } })?.error;
    throw new ApiError(
      errObj?.code ?? String(res.status),
      errObj?.message ?? "Gagal memuat data dashboard.",
      res.status,
    );
  }
  return json as T;
}

export interface ProductOption {
  productId: string;
  productName: string;
}

export interface StockSummaryV2 {
  data: {
    totalDemandWeeklyDus: number;
    prevWeeklyDemandDus: number;
    demandDeltaPct: number;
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
    period: string;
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
    salesDeltaPct: number;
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

export function getV2Products(signal?: AbortSignal) {
  return aiGet<{ data: ProductOption[] }>("/products", undefined, signal);
}

export function getStockSummaryV2(signal?: AbortSignal) {
  return aiGet<StockSummaryV2>("/stock/summary", undefined, signal);
}

export function getProductRankingV2(
  params: {
    period?: "week" | "month" | "quarter" | "year";
    sort?: "asc" | "desc";
    limit?: number;
    startDate?: string;
    endDate?: string;
  },
  signal?: AbortSignal,
) {
  return aiGet<ProductRankingV2>("/stock/product-ranking", params, signal);
}

export function getMonthlyDemandV2(
  params: { year: number; productId?: string | null; month?: number | null },
  signal?: AbortSignal,
) {
  return aiGet<MonthlyDemandV2>(
    "/stock/monthly-demand-heatmap",
    {
      year: params.year,
      productId: params.productId ?? undefined,
      month: params.month ?? undefined,
    },
    signal,
  );
}

export function getAvailableVsPredictionV2(
  params: {
    horizonWeeks: 1 | 2;
    sortBy: "restock_priority" | "predicted_demand";
    limit?: number;
    productId?: string | null;
    search?: string;
  },
  signal?: AbortSignal,
) {
  return aiGet<AvailableVsPredictionV2>(
    "/stock/available-vs-prediction",
    {
      horizonWeeks: params.horizonWeeks,
      sortBy: params.sortBy,
      limit: params.limit ?? 5,
      productId: params.productId ?? undefined,
      search: params.search || undefined,
    },
    signal,
  );
}

export function getFinanceSummaryV2(signal?: AbortSignal) {
  return aiGet<FinanceSummaryV2>("/finance/summary", undefined, signal);
}

export function getSalesTrendV2(
  params: { startDate: string; endDate: string; storeType: "semua" | "agen" | "toko" },
  signal?: AbortSignal,
) {
  return aiGet<SalesTrendV2>("/finance/sales-trend", params, signal);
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
  return aiGet<PaymentMethodsV2>("/finance/payment-methods", params, signal);
}

export function getReceivablesAgingV2(
  params: {
    startDate?: string;
    endDate?: string;
    ageBuckets?: string;
    bucketFilter?: string;
  },
  signal?: AbortSignal,
) {
  return aiGet<ReceivablesAgingV2>("/finance/receivables/aging", params, signal);
}
