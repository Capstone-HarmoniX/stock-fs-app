import type {
  AppState,
  ID,
  Order,
  OrderItem,
  Payment,
  PaymentMethod,
  Product,
  Result,
  Store,
} from "./types";

export interface Ctx {
  now: string; // ISO datetime
  id: () => ID;
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

export function isValidQty(qty: unknown): qty is number {
  return typeof qty === "number" && Number.isInteger(qty) && qty > 0;
}

/* ---------------------------------------------------------------- selectors */

export function stockByProduct(state: AppState): Map<ID, number> {
  const stock = new Map<ID, number>(state.products.map((p) => [p.id, 0]));
  for (const m of state.movements) stock.set(m.productId, (stock.get(m.productId) ?? 0) + m.qtyDus);
  return stock;
}

export function reservedByProduct(state: AppState): Map<ID, number> {
  const reserved = new Map<ID, number>();
  for (const o of state.orders) {
    if (o.status !== "confirmed") continue;
    for (const i of o.items) reserved.set(i.productId, (reserved.get(i.productId) ?? 0) + i.qtyDus);
  }
  return reserved;
}

export function orderTotal(order: Pick<Order, "items">): number {
  return order.items.reduce((sum, i) => sum + i.qtyDus * i.pricePerDus, 0);
}

export function orderDus(order: Pick<Order, "items">): number {
  return order.items.reduce((sum, i) => sum + i.qtyDus, 0);
}

export function paidAmount(payment: Payment): number {
  return payment.entries.reduce((sum, e) => sum + e.amount, 0);
}

export function remaining(payment: Payment): number {
  return Math.max(0, payment.amount - paidAmount(payment));
}

export function isLunas(payment: Payment): boolean {
  return remaining(payment) === 0;
}

export function outstandingByStore(state: AppState): Map<ID, number> {
  const out = new Map<ID, number>();
  for (const p of state.payments) {
    const r = remaining(p);
    if (r > 0) out.set(p.storeId, (out.get(p.storeId) ?? 0) + r);
  }
  return out;
}

export function totalOutstanding(state: AppState): number {
  return state.payments.reduce((sum, p) => sum + remaining(p), 0);
}

export function lowStockProducts(state: AppState): Product[] {
  const stock = stockByProduct(state);
  return state.products.filter((p) => (stock.get(p.id) ?? 0) < p.minStockDus);
}

export type StockStatus = "aman" | "menipis" | "habis";

export function stockStatus(stock: number, minStockDus: number): StockStatus {
  if (stock === 0) return "habis";
  if (stock < minStockDus) return "menipis";
  return "aman";
}

/* ---------------------------------------------------------------- products */

export interface ProductInput {
  name: string;
  size: string;
  category: string;
  unitsPerDus: number;
  pricePerDus: number;
  minStockDus: number;
}

function validateProduct(input: ProductInput): string | null {
  if (!input.name.trim()) return "Nama produk wajib diisi.";
  if (!isValidQty(input.unitsPerDus)) return "Isi per dus harus angka bulat lebih dari 0.";
  if (!isValidQty(input.pricePerDus)) return "Harga per dus harus lebih dari 0.";
  if (!Number.isInteger(input.minStockDus) || input.minStockDus < 0) return "Stok minimum tidak boleh negatif.";
  return null;
}

export function addProduct(state: AppState, input: ProductInput, initialStock: number, ctx: Ctx): Result<AppState> {
  const err = validateProduct(input);
  if (err) return fail(err);
  if (!Number.isInteger(initialStock) || initialStock < 0) return fail("Stok awal tidak boleh negatif.");
  const product: Product = { id: ctx.id(), ...input, name: input.name.trim() };
  const movements = initialStock > 0
    ? [...state.movements, { id: ctx.id(), productId: product.id, type: "initial" as const, qtyDus: initialStock, note: "Stok awal", createdAt: ctx.now }]
    : state.movements;
  return ok({ ...state, products: [...state.products, product], movements });
}

export function updateProduct(state: AppState, id: ID, input: ProductInput): Result<AppState> {
  const err = validateProduct(input);
  if (err) return fail(err);
  if (!state.products.some((p) => p.id === id)) return fail("Produk tidak ditemukan.");
  return ok({ ...state, products: state.products.map((p) => (p.id === id ? { ...p, ...input, name: input.name.trim() } : p)) });
}

export function setProductArchived(state: AppState, id: ID, archived: boolean): Result<AppState> {
  if (!state.products.some((p) => p.id === id)) return fail("Produk tidak ditemukan.");
  return ok({ ...state, products: state.products.map((p) => (p.id === id ? { ...p, archived: archived || undefined } : p)) });
}

/** Permanent delete is only safe before the product appears in any order; its stock movements go with it. */
export function deleteProduct(state: AppState, id: ID): Result<AppState> {
  if (!state.products.some((p) => p.id === id)) return fail("Produk tidak ditemukan.");
  if (state.orders.some((o) => o.items.some((i) => i.productId === id))) {
    return fail("Produk sudah pernah masuk pesanan. Arsipkan saja agar riwayat tetap utuh.");
  }
  return ok({
    ...state,
    products: state.products.filter((p) => p.id !== id),
    movements: state.movements.filter((m) => m.productId !== id),
  });
}

/* ---------------------------------------------------------------- stock */

export function addStockIn(state: AppState, productId: ID, qty: number, note: string, ctx: Ctx): Result<AppState> {
  if (!state.products.some((p) => p.id === productId)) return fail("Produk tidak ditemukan.");
  if (!isValidQty(qty)) return fail("Jumlah barang masuk harus angka bulat lebih dari 0.");
  return ok({
    ...state,
    movements: [...state.movements, { id: ctx.id(), productId, type: "in", qtyDus: qty, note: note.trim() || undefined, createdAt: ctx.now }],
  });
}

/** Friday recount: set stock to what was physically counted. */
export function adjustStock(state: AppState, productId: ID, countedQty: number, note: string, ctx: Ctx): Result<AppState> {
  if (!state.products.some((p) => p.id === productId)) return fail("Produk tidak ditemukan.");
  if (!Number.isInteger(countedQty) || countedQty < 0) return fail("Hasil hitung harus angka bulat, minimal 0.");
  const current = stockByProduct(state).get(productId) ?? 0;
  const diff = countedQty - current;
  if (diff === 0) return fail("Hasil hitung sama dengan stok tercatat, tidak ada yang diubah.");
  return ok({
    ...state,
    movements: [...state.movements, { id: ctx.id(), productId, type: "adjust", qtyDus: diff, note: note.trim() || "Hitung ulang stok", createdAt: ctx.now }],
  });
}

/* ---------------------------------------------------------------- stores */

export interface StoreInput {
  name: string;
  area: string;
  phone?: string;
  notes?: string;
}

function validateStore(state: AppState, input: StoreInput, excludeId?: ID): string | null {
  const name = input.name.trim();
  if (!name) return "Nama toko wajib diisi.";
  if (state.stores.some((s) => s.id !== excludeId && s.name.toLowerCase() === name.toLowerCase())) return "Toko dengan nama ini sudah ada.";
  return null;
}

export function addStore(state: AppState, input: StoreInput, ctx: Ctx): Result<{ state: AppState; store: Store }> {
  const err = validateStore(state, input);
  if (err) return fail(err);
  const store: Store = { ...input, id: ctx.id(), name: input.name.trim() };
  return ok({ state: { ...state, stores: [...state.stores, store] }, store });
}

export function updateStore(state: AppState, id: ID, input: StoreInput): Result<AppState> {
  if (!state.stores.some((s) => s.id === id)) return fail("Toko tidak ditemukan.");
  const err = validateStore(state, input, id);
  if (err) return fail(err);
  const clean = { name: input.name.trim(), area: input.area.trim(), phone: input.phone?.trim() || undefined, notes: input.notes?.trim() || undefined };
  return ok({ ...state, stores: state.stores.map((s) => (s.id === id ? { ...s, ...clean } : s)) });
}

export function setStoreArchived(state: AppState, id: ID, archived: boolean): Result<AppState> {
  if (!state.stores.some((s) => s.id === id)) return fail("Toko tidak ditemukan.");
  return ok({ ...state, stores: state.stores.map((s) => (s.id === id ? { ...s, archived: archived || undefined } : s)) });
}

/** Permanent delete is only safe before the store has any order history. */
export function deleteStore(state: AppState, id: ID): Result<AppState> {
  if (!state.stores.some((s) => s.id === id)) return fail("Toko tidak ditemukan.");
  if (state.orders.some((o) => o.storeId === id) || state.payments.some((p) => p.storeId === id)) {
    return fail("Toko punya riwayat pesanan. Arsipkan saja agar riwayat tetap utuh.");
  }
  return ok({ ...state, stores: state.stores.filter((s) => s.id !== id) });
}

/* ---------------------------------------------------------------- orders */

export interface OrderInput {
  storeId: ID;
  deliveryDate: string;
  items: { productId: ID; qtyDus: number }[];
}

export function createOrder(state: AppState, input: OrderInput, ctx: Ctx): Result<{ state: AppState; order: Order }> {
  if (!state.stores.some((s) => s.id === input.storeId)) return fail("Pilih toko terlebih dahulu.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.deliveryDate)) return fail("Pilih tanggal kirim.");
  if (input.items.length === 0) return fail("Tambahkan minimal satu produk.");
  const seen = new Set<ID>();
  const items: OrderItem[] = [];
  for (const i of input.items) {
    const product = state.products.find((p) => p.id === i.productId);
    if (!product) return fail("Produk tidak ditemukan.");
    if (seen.has(i.productId)) return fail(`${product.name} dimasukkan dua kali.`);
    if (!isValidQty(i.qtyDus)) return fail(`Jumlah ${product.name} harus angka bulat lebih dari 0.`);
    seen.add(i.productId);
    items.push({ productId: i.productId, qtyDus: i.qtyDus, pricePerDus: product.pricePerDus });
  }
  const order: Order = { id: ctx.id(), storeId: input.storeId, deliveryDate: input.deliveryDate, status: "confirmed", items, createdAt: ctx.now };
  return ok({ state: { ...state, orders: [...state.orders, order] }, order });
}

/** Edit a pending order's date and items. Existing lines keep their agreed price; new lines use the current product price. */
export function updateOrder(state: AppState, orderId: ID, input: Omit<OrderInput, "storeId">): Result<AppState> {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return fail("Pesanan tidak ditemukan.");
  if (order.status !== "confirmed") return fail("Hanya pesanan yang belum dikirim yang bisa diubah.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.deliveryDate)) return fail("Pilih tanggal kirim.");
  if (input.items.length === 0) return fail("Tambahkan minimal satu produk.");
  const seen = new Set<ID>();
  const items: OrderItem[] = [];
  for (const i of input.items) {
    const product = state.products.find((p) => p.id === i.productId);
    if (!product) return fail("Produk tidak ditemukan.");
    if (seen.has(i.productId)) return fail(`${product.name} dimasukkan dua kali.`);
    if (!isValidQty(i.qtyDus)) return fail(`Jumlah ${product.name} harus angka bulat lebih dari 0.`);
    seen.add(i.productId);
    const existing = order.items.find((x) => x.productId === i.productId);
    items.push({ productId: i.productId, qtyDus: i.qtyDus, pricePerDus: existing?.pricePerDus ?? product.pricePerDus });
  }
  return ok({ ...state, orders: state.orders.map((o) => (o.id === orderId ? { ...o, deliveryDate: input.deliveryDate, items } : o)) });
}

export function cancelOrder(state: AppState, orderId: ID): Result<AppState> {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return fail("Pesanan tidak ditemukan.");
  if (order.status !== "confirmed") return fail("Hanya pesanan yang belum dikirim yang bisa dibatalkan.");
  return ok({ ...state, orders: state.orders.map((o) => (o.id === orderId ? { ...o, status: "cancelled" } : o)) });
}

export interface Shortage {
  productId: ID;
  need: number;
  have: number;
}

export function shortagesFor(state: AppState, order: Order): Shortage[] {
  const stock = stockByProduct(state);
  return order.items
    .map((i) => ({ productId: i.productId, need: i.qtyDus, have: stock.get(i.productId) ?? 0 }))
    .filter((s) => s.need > s.have);
}

export function deliverOrder(state: AppState, orderId: ID, method: PaymentMethod | undefined, ctx: Ctx): Result<AppState> {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return fail("Pesanan tidak ditemukan.");
  if (order.status !== "confirmed") return fail("Pesanan ini sudah dikirim atau dibatalkan.");
  if (method !== "cash" && method !== "bon") return fail("Pilih metode pembayaran: lunas atau bon.");
  const short = shortagesFor(state, order);
  if (short.length > 0) {
    const names = short.map((s) => {
      const p = state.products.find((x) => x.id === s.productId);
      return `${p?.name ?? "Produk"} (kurang ${s.need - s.have} dus)`;
    });
    return fail(`Stok tidak cukup: ${names.join(", ")}.`);
  }
  const amount = orderTotal(order);
  const payment: Payment = {
    id: ctx.id(),
    orderId,
    storeId: order.storeId,
    method,
    amount,
    entries: method === "cash" ? [{ id: ctx.id(), amount, paidAt: ctx.now }] : [],
    createdAt: ctx.now,
  };
  return ok({
    ...state,
    orders: state.orders.map((o) => (o.id === orderId ? { ...o, status: "delivered", deliveredAt: ctx.now } : o)),
    movements: [
      ...state.movements,
      ...order.items.map((i) => ({ id: ctx.id(), productId: i.productId, type: "delivery" as const, qtyDus: -i.qtyDus, orderId, createdAt: ctx.now })),
    ],
    payments: [...state.payments, payment],
  });
}

/** Undo a delivery: stock comes back, the payment record is removed, the order is pending again. */
export function revertDelivery(state: AppState, orderId: ID, ctx: Ctx): Result<AppState> {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return fail("Pesanan tidak ditemukan.");
  if (order.status !== "delivered") return fail("Hanya pesanan terkirim yang bisa dikembalikan.");
  return ok({
    ...state,
    orders: state.orders.map((o) => (o.id === orderId ? { ...o, status: "confirmed" as const, deliveredAt: undefined } : o)),
    movements: [
      ...state.movements,
      ...order.items.map((i) => ({ id: ctx.id(), productId: i.productId, type: "delivery" as const, qtyDus: i.qtyDus, orderId, note: "Pengiriman dibatalkan", createdAt: ctx.now })),
    ],
    payments: state.payments.filter((p) => p.orderId !== orderId),
  });
}

/** Reopen a cancelled order so it can be edited and delivered again. */
export function reopenOrder(state: AppState, orderId: ID): Result<AppState> {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return fail("Pesanan tidak ditemukan.");
  if (order.status !== "cancelled") return fail("Hanya pesanan batal yang bisa dibuka kembali.");
  return ok({ ...state, orders: state.orders.map((o) => (o.id === orderId ? { ...o, status: "confirmed" as const } : o)) });
}

/* ---------------------------------------------------------------- payments */

export function recordPayment(state: AppState, paymentId: ID, amount: number, ctx: Ctx): Result<AppState> {
  const payment = state.payments.find((p) => p.id === paymentId);
  if (!payment) return fail("Tagihan tidak ditemukan.");
  if (!Number.isInteger(amount) || amount <= 0) return fail("Jumlah bayar harus lebih dari 0.");
  const left = remaining(payment);
  if (left === 0) return fail("Bon ini sudah lunas.");
  if (amount > left) return fail("Jumlah bayar melebihi sisa bon.");
  return ok({
    ...state,
    payments: state.payments.map((p) => (p.id === paymentId ? { ...p, entries: [...p.entries, { id: ctx.id(), amount, paidAt: ctx.now }] } : p)),
  });
}

/** Pay a store's open bons oldest first, splitting one amount across them. */
export function recordStorePayment(state: AppState, storeId: ID, amount: number, ctx: Ctx): Result<AppState> {
  if (!Number.isInteger(amount) || amount <= 0) return fail("Jumlah bayar harus lebih dari 0.");
  const open = state.payments
    .filter((p) => p.storeId === storeId && remaining(p) > 0)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const total = open.reduce((s, p) => s + remaining(p), 0);
  if (total === 0) return fail("Toko ini tidak punya bon.");
  if (amount > total) return fail("Jumlah bayar melebihi total bon toko.");
  let left = amount;
  let next = state;
  for (const p of open) {
    if (left === 0) break;
    const pay = Math.min(left, remaining(p));
    const r = recordPayment(next, p.id, pay, ctx);
    if (!r.ok) return r;
    next = r.value;
    left -= pay;
  }
  return ok(next);
}
