"use client";

import { api } from "./client";
import type { StockStatus } from "./products";

interface LowStockProduct {
  productId: string;
  name: string;
  minStockDus: number;
  stockDus: number;
  stockStatus: StockStatus;
}

interface NextDeliveryOrder {
  orderId: string;
  customerName: string;
  totalDus: number;
}

export interface DashboardSummary {
  totalBonRp: number;
  bonStoreCount: number;
  totalStockDus: number;
  productCount: number;
  salesRp: number;
  salesLast7DaysRp: number;
  salesPrev7DaysRp: number;
  weeklySalesRp: { weekStart: string; totalRp: number; current: boolean }[];
  pendingDeliveries: number;
  overdueDeliveries: number;
  nextDelivery: { date: string; orders: NextDeliveryOrder[] } | null;
  lowStock: LowStockProduct[];
  lowStockCount: number;
}

export function getDashboardSummary(signal?: AbortSignal): Promise<DashboardSummary> {
  return api.get<DashboardSummary>("/dashboard/summary", undefined, signal);
}

/** Sidebar badge counts, from the dashboard summary (lowStockCount, bonStoreCount, pendingDeliveries). */
export interface Badges {
  lowStockCount: number;
  bonStoreCount: number;
  pendingDeliveries: number;
}

export function getBadges(signal?: AbortSignal): Promise<Badges> {
  return getDashboardSummary(signal).then((d) => ({
    lowStockCount: d.lowStockCount,
    bonStoreCount: d.bonStoreCount,
    pendingDeliveries: d.pendingDeliveries,
  }));
}

export interface StockPrediction {
  productId: string;
  productName: string;
  currentStockDus: number;
  predictedDemandDus: number;
  recommendedRestockDus: number;
  stockStatus: "aman" | "menipis" | "kritis";
}

export interface PredictionResult {
  generatedAt: string;
  horizonDays: number;
  modelName: string | null;
  modelVersion: string | null;
  predictions: StockPrediction[];
  insufficientHistory: { productId: string; productName: string; entries: number }[];
}

export function getStockPredictions(horizonDays = 7, signal?: AbortSignal): Promise<PredictionResult> {
  return api.get<PredictionResult>("/predictions/stock", { horizonDays }, signal);
}
