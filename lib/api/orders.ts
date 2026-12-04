"use client";

import { api } from "./client";

export type OrderStatus = "dipesan" | "dikirim" | "dibatalkan";
export type PaymentStatus = "lunas" | "bon";
export type PaymentMethod = "cash" | "bon";

export interface ApiOrderItem {
  productId: string;
  productName: string;
  qtyDus: number;
  pricePerDusRp: number;
  subtotalRp: number;
}

/** Order as returned by GET /orders (contract 3.8 + v1.3 fields). */
export interface ApiOrder {
  orderId: string;
  customerName: string;
  storeId: string;
  orderDate: string;
  scheduledDeliveryDate: string | null;
  deliveredDate: string | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  totalRp: number;
  totalDus: number;
  paidRp: number;
  remainingRp: number;
  items: ApiOrderItem[];
  createdAt: string;
}

export interface ApiOrderPayment {
  paymentId: string;
  amountRp: number;
  paidDate: string;
  /** Set when the owner reversed this payment; it no longer counts as paid. */
  reversedAt?: string | null;
  reverseReason?: string | null;
}

export interface ApiOrderDetail extends ApiOrder {
  payments: ApiOrderPayment[];
}

interface ListResponse {
  items: ApiOrder[];
  page: number;
  limit: number;
  total: number;
}

export interface OrderListParams {
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  customerName?: string;
  storeId?: string;
  sort?: "orderDate" | "scheduledDeliveryDate";
  page?: number;
  limit?: number;
}

export function listOrders(params: OrderListParams = {}, signal?: AbortSignal): Promise<ListResponse> {
  return api.get<ListResponse>("/orders", { ...params, limit: params.limit ?? 20 }, signal);
}

export function getOrder(id: string, signal?: AbortSignal): Promise<ApiOrderDetail> {
  return api.get<ApiOrderDetail>(`/orders/${id}`, undefined, signal);
}

export interface OrderCreate {
  storeId?: string;
  customerName?: string;
  scheduledDeliveryDate?: string;
  paymentMethod: PaymentMethod;
  items: { productId: string; qtyDus: number }[];
}

export function createOrder(body: OrderCreate) {
  return api.post<{ orderId: string; status: OrderStatus; paymentStatus: PaymentStatus; totalRp: number }>("/orders", body);
}

export interface OrderEdit {
  scheduledDeliveryDate?: string | null;
  items?: { productId: string; qtyDus: number }[];
}

export function updateOrder(id: string, body: OrderEdit) {
  return api.patch<ApiOrderDetail>(`/orders/${id}`, body);
}

export function cancelOrder(id: string) {
  return api.post<{ orderId: string; status: OrderStatus }>(`/orders/${id}/cancel`);
}

export function deliverOrder(id: string) {
  return api.post<{ orderId: string; status: OrderStatus; stockAfter: { productId: string; stockDus: number }[] }>(`/orders/${id}/deliver`, {});
}

export function revertDelivery(id: string) {
  return api.post<{ orderId: string; status: OrderStatus }>(`/orders/${id}/revert-delivery`, {});
}

export function reopenOrder(id: string) {
  return api.post<{ orderId: string; status: OrderStatus }>(`/orders/${id}/reopen`, {});
}

/** Record a partial bon payment on one order (contract B1). */
export function payOrder(id: string, amountRp: number) {
  return api.post<{ orderId: string; paymentStatus: PaymentStatus; paidRp: number; remainingRp: number }>(`/orders/${id}/payments`, { amountRp });
}

/** Owner only: reverse one payment (`paymentId`) or all of an order's payments. */
export function reversePayment(id: string, reason: string, paymentId?: string) {
  return api.post<{ orderId: string; reversedCount: number; paymentStatus: PaymentStatus; paidRp: number; remainingRp: number }>(`/orders/${id}/payments/reverse`, { reason, paymentId });
}

/** Mark a bon fully paid (contract 3.10). */
export function settleOrder(id: string) {
  return api.patch<{ orderId: string; paymentStatus: PaymentStatus }>(`/orders/${id}/payment`, { paymentStatus: "lunas" });
}
