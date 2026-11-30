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
  page?: number;
  limit?: number;
}

export function listProducts(params: ProductListParams = {}, signal?: AbortSignal): Promise<ListResponse> {
  return api.get<ListResponse>("/products", { ...params, limit: params.limit ?? 100 }, signal);
}

export function getProduct(id: string, signal?: AbortSignal): Promise<ApiProductDetail> {
  return api.get<ApiProductDetail>(`/products/${id}`, undefined, signal);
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

export function stockIn(productId: string, qtyDus: number, note?: string) {
  return api.post<{ productId: string; stockDus: number }>("/stock/in", { productId, qtyDus, note });
}

export function stockAdjust(productId: string, countedDus: number, note?: string) {
  return api.post<{ productId: string; stockDus: number; diffDus: number }>("/stock/adjust", { productId, countedDus, note });
}

export function stockOut(productId: string, qtyDus: number, note?: string) {
  return api.post<{ productId: string; stockDus: number }>("/stock/out", { productId, qtyDus, note });
}
