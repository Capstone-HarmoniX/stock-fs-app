"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import * as domain from "./domain";
import { buildSeed } from "./seed";
import type { AppState, ID, PaymentMethod, Result, Store } from "./types";

const STORAGE_KEY = "byn:state:v2";

function newCtx(): domain.Ctx {
  return { now: new Date().toISOString(), id: () => crypto.randomUUID() };
}

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as AppState;
  } catch {
    // Private mode or corrupt data: fall back to fresh demo data.
  }
  return buildSeed();
}

interface StoreValue {
  state: AppState;
  ready: boolean;
  addProduct: (input: domain.ProductInput, initialStock: number) => Result<AppState>;
  updateProduct: (id: ID, input: domain.ProductInput) => Result<AppState>;
  setProductArchived: (id: ID, archived: boolean) => Result<AppState>;
  deleteProduct: (id: ID) => Result<AppState>;
  addStockIn: (productId: ID, qty: number, note: string) => Result<AppState>;
  adjustStock: (productId: ID, counted: number, note: string) => Result<AppState>;
  addStore: (input: domain.StoreInput) => Result<{ state: AppState; store: Store }>;
  updateStore: (id: ID, input: domain.StoreInput) => Result<AppState>;
  setStoreArchived: (id: ID, archived: boolean) => Result<AppState>;
  deleteStore: (id: ID) => Result<AppState>;
  createOrder: (input: domain.OrderInput) => Result<{ state: AppState; order: AppState["orders"][number] }>;
  updateOrder: (orderId: ID, input: Omit<domain.OrderInput, "storeId">) => Result<AppState>;
  cancelOrder: (orderId: ID) => Result<AppState>;
  deliverOrder: (orderId: ID, method: PaymentMethod | undefined) => Result<AppState>;
  revertDelivery: (orderId: ID) => Result<AppState>;
  reopenOrder: (orderId: ID) => Result<AppState>;
  recordPayment: (paymentId: ID, amount: number) => Result<AppState>;
  recordStorePayment: (storeId: ID, amount: number) => Result<AppState>;
  resetDemo: () => void;
}

const StoreContext = createContext<StoreValue | null>(null);

const EMPTY: AppState = { products: [], movements: [], stores: [], orders: [], payments: [] };

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(EMPTY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Loaded after mount: localStorage and "today" only exist in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState(load());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage full or blocked: the session still works in memory.
    }
  }, [state, ready]);

  const run = useCallback(<T,>(fn: (s: AppState) => Result<T>, pick: (v: T) => AppState): Result<T> => {
    const r = fn(state);
    if (r.ok) setState(pick(r.value));
    return r;
  }, [state]);

  const value = useMemo<StoreValue>(() => {
    const same = (s: AppState) => s;
    return {
      state,
      ready,
      addProduct: (input, initial) => run((s) => domain.addProduct(s, input, initial, newCtx()), same),
      updateProduct: (id, input) => run((s) => domain.updateProduct(s, id, input), same),
      setProductArchived: (id, archived) => run((s) => domain.setProductArchived(s, id, archived), same),
      deleteProduct: (id) => run((s) => domain.deleteProduct(s, id), same),
      addStockIn: (pid, qty, note) => run((s) => domain.addStockIn(s, pid, qty, note, newCtx()), same),
      adjustStock: (pid, counted, note) => run((s) => domain.adjustStock(s, pid, counted, note, newCtx()), same),
      addStore: (input) => run((s) => domain.addStore(s, input, newCtx()), (v) => v.state),
      updateStore: (id, input) => run((s) => domain.updateStore(s, id, input), same),
      setStoreArchived: (id, archived) => run((s) => domain.setStoreArchived(s, id, archived), same),
      deleteStore: (id) => run((s) => domain.deleteStore(s, id), same),
      createOrder: (input) => run((s) => domain.createOrder(s, input, newCtx()), (v) => v.state),
      updateOrder: (id, input) => run((s) => domain.updateOrder(s, id, input), same),
      cancelOrder: (id) => run((s) => domain.cancelOrder(s, id), same),
      deliverOrder: (id, method) => run((s) => domain.deliverOrder(s, id, method, newCtx()), same),
      revertDelivery: (id) => run((s) => domain.revertDelivery(s, id, newCtx()), same),
      reopenOrder: (id) => run((s) => domain.reopenOrder(s, id), same),
      recordPayment: (id, amount) => run((s) => domain.recordPayment(s, id, amount, newCtx()), same),
      recordStorePayment: (id, amount) => run((s) => domain.recordStorePayment(s, id, amount, newCtx()), same),
      resetDemo: () => setState(buildSeed()),
    };
  }, [state, ready, run]);

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside <StoreProvider>");
  return ctx;
}

export function useLookups() {
  const { state } = useStore();
  return useMemo(() => ({
    stock: domain.stockByProduct(state),
    reserved: domain.reservedByProduct(state),
    outstanding: domain.outstandingByStore(state),
    product: (id: ID) => state.products.find((p) => p.id === id),
    store: (id: ID) => state.stores.find((s) => s.id === id),
    paymentFor: (orderId: ID) => state.payments.find((p) => p.orderId === orderId),
  }), [state]);
}
