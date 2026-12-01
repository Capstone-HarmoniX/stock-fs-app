"use client";

import { api } from "./client";

export type StockStatus = "aman" | "menipis" | "habis";

/** Product as returned by GET /products (docs/INTEGRATION.md §6.1). Size is part of `name`. */
export interface ApiProduct {
  productId: string;
  name: string;
  category: string;
  categoryId: string;
  unit: "dus";
  stockDus: number;
  reservedDus: number;
  availableDus: number;
  minStockDus: number;
  pricePerDusRp: number;
  lowStock: boolean;
  stockStatus: StockStatus;
  archived: boolean;
}

export interface ApiProductDetail extends ApiProduct {
  createdAt: string;
  updatedAt: string;
}

interface ListResponse {
  items: ApiProduct[];
  page: number;
  limit: number;
  total: number;
}

export interface ProductListParams {
  search?: string;
  lowStock?: boolean;
  /** Omit for all, `false` for active only, `true` for archived only. */
  archived?: boolean;
  page?: number;
  limit?: number;
}

export function listProducts(params: ProductListParams = {}, signal?: AbortSignal): Promise<ListResponse> {
  return api.get<ListResponse>("/products", { ...params, limit: params.limit ?? 100 }, signal);
}

export function getProduct(id: string, signal?: AbortSignal): Promise<ApiProductDetail> {
  return api.get<ApiProductDetail>(`/products/${id}`, undefined, signal);
}

/** A stock movement row from GET /stock/movements (docs/INTEGRATION.md §6.5). */
export interface ApiMovement {
  movementId: string;
  productId: string;
  source: "initial" | "in" | "out" | "delivery" | "adjust";
  type: "in" | "out";
  qtyDus: number;
  referenceId: string | null;
  productName: string;
  customerName: string | null;
  note: string | null;
  createdAt: string;
}

export function listMovements(productId: string, signal?: AbortSignal) {
  return api.get<{ items: ApiMovement[]; page: number; limit: number; total: number }>(
    "/stock/movements",
    { productId, limit: 50 },
    signal,
  );
}

export interface ProductCreate {
  name: string;
  category: string;
  pricePerDusRp: number;
  minStockDus: number;
  initialStockDus: number;
}

export function createProduct(body: ProductCreate) {
  return api.post<{ productId: string; stockDus: number }>("/products", body);
}

export type ProductUpdate = Partial<Pick<ProductCreate, "name" | "category" | "pricePerDusRp" | "minStockDus">>;

export function updateProduct(id: string, body: ProductUpdate) {
  return api.patch<ApiProductDetail>(`/products/${id}`, body);
}

export function setProductArchived(id: string, archived: boolean) {
  return api.patch<ApiProductDetail>(`/products/${id}`, { archived });
}

export function deleteProduct(id: string) {
  return api.del<{ productId: string }>(`/products/${id}`);
}

export function stockIn(productId: string, qtyDus: number, note?: string) {
  return api.post<{ productId: string; stockDus: number }>("/stock/in", { productId, qtyDus, note });
}

export function stockAdjust(productId: string, countedDus: number, note?: string) {
  return api.post<{ productId: string; stockDus: number; diffDus: number }>("/stock/adjust", { productId, countedDus, note });
}

export function stockOut(productId: string, qtyDus: number, note?: string) {
  return api.post<{ productId: string; stockDus: number }>("/stock/out", { productId, qtyDus, note });
}
