"use client";

import { api } from "./client";

/** toko pays cash only; agen may take bon (contract v1.5). */
export type StoreType = "toko" | "agen";

/** Store as returned by GET /stores and /stores/{id} (contract T1/T2, +archived in v1.4). */
export interface ApiStore {
  storeId: string;
  code: string;
  name: string;
  area: string;
  phone: string | null;
  notes: string | null;
  type: StoreType;
  outstandingRp: number;
  openBonCount: number;
  oldestBonDays: number;
  archived: boolean;
}

export interface ApiStoreDetail extends ApiStore {
  createdAt: string;
}

interface ListResponse {
  items: ApiStore[];
  page: number;
  limit: number;
  total: number;
}

export interface StoreListParams {
  search?: string;
  hasBon?: boolean;
  /** Omit for all, `false` for active only, `true` for archived only. */
  archived?: boolean;
  page?: number;
  limit?: number;
}

export function listStores(params: StoreListParams = {}, signal?: AbortSignal): Promise<ListResponse> {
  return api.get<ListResponse>("/stores", { ...params, limit: params.limit ?? 100 }, signal);
}

export function getStore(id: string, signal?: AbortSignal): Promise<ApiStoreDetail> {
  return api.get<ApiStoreDetail>(`/stores/${id}`, undefined, signal);
}

export interface StoreInput {
  name: string;
  area?: string;
  phone?: string | null;
  notes?: string | null;
  type?: StoreType;
}

export function createStore(body: StoreInput) {
  return api.post<ApiStoreDetail>("/stores", body);
}

export function updateStore(id: string, body: Partial<StoreInput>) {
  return api.patch<ApiStoreDetail>(`/stores/${id}`, body);
}

export function setStoreArchived(id: string, archived: boolean) {
  return api.patch<ApiStoreDetail>(`/stores/${id}`, { archived });
}

export function deleteStore(id: string) {
  return api.del<{ storeId: string }>(`/stores/${id}`);
}

/** B2: pay a store's bons, oldest first. */
export function payStore(id: string, amountRp: number) {
  return api.post<{ storeId: string; outstandingRp: number }>(`/stores/${id}/payments`, { amountRp });
}

/** B3: one row per store with unpaid bon (bon screen). */
export interface ReceivableRow {
  storeId: string;
  customerName: string;
  area: string;
  outstandingRp: number;
  openBonCount: number;
  oldestBonDays: number;
}

export function receivablesByStore(search: string | undefined, signal?: AbortSignal) {
  return api.get<{ totalBonRp: number; items: ReceivableRow[]; page: number; limit: number; total: number }>(
    "/receivables/by-store",
    { search, limit: 100 },
    signal,
  );
}
