import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import { getDb, schema, withUser, type Executor, type Tx } from "@/lib/db";
import { ApiError, CODES, badFormat, notFound, type Page } from "../http";
import type { Ctx } from "../route";
import { jakartaIso } from "../time";
import { likeTerm, num, today, userRefs } from "./common";
import { findOrCreateStore, type StoreType } from "./stores";

const TOKO_LUNAS_ONLY = "Pelanggan toko hanya bisa bayar lunas (cash). Bon/tempo hanya untuk agen.";

const { orders, orderItems, payments, paymentEntries, stores, products, stockMovements } = schema;

export const ORDER_STATUSES = ["dipesan", "dikirim", "dibatalkan"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const PAYMENT_METHODS = ["cash", "bon"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_STATUSES = ["lunas", "bon"] as const;

/* ------------------------------------------------------------- read side */

const totalRp = sql<number>`(select coalesce(sum(oi.qty_dus::bigint * oi.price_per_dus_rp), 0) from ${orderItems} oi where oi.order_id = "orders"."id")`.mapWith(Number);
const totalDus = sql<number>`(select coalesce(sum(oi.qty_dus), 0) from ${orderItems} oi where oi.order_id = "orders"."id")`.mapWith(Number);
const paidRp = sql<number>`(select coalesce(sum(e.amount_rp), 0) from ${paymentEntries} e where e.payment_id = "payments"."id" and e.reversed_at is null)`.mapWith(Number);
const remainingSql = sql`("payments"."amount_rp" - (select coalesce(sum(e.amount_rp), 0) from ${paymentEntries} e where e.payment_id = "payments"."id" and e.reversed_at is null))`;

function orderQuery(db: Executor) {
  return db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      customerName: stores.name,
      orderDate: orders.orderDate,
      scheduledDeliveryDate: orders.scheduledDeliveryDate,
      status: orders.status,
      deliveredDate: orders.deliveredDate,
      deliveredAt: orders.deliveredAt,
      cancelledAt: orders.cancelledAt,
      createdAt: orders.createdAt,
      createdBy: orders.createdBy,
      deliveredBy: orders.deliveredBy,
      cancelledBy: orders.cancelledBy,
      paymentId: payments.id,
      paymentMethod: payments.method,
      amountRp: payments.amountRp,
      totalRp,
      totalDus,
      paidRp,
    })
    .from(orders)
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .innerJoin(payments, eq(payments.orderId, orders.id));
}

type OrderRow = Awaited<ReturnType<ReturnType<typeof orderQuery>["execute"]>>[number];

async function itemsFor(db: Executor, orderIds: string[]) {
  const map = new Map<string, { productId: string; productName: string; qtyDus: number; pricePerDusRp: number; subtotalRp: number }[]>();
  if (!orderIds.length) return map;
  const rows = await db
    .select({
      orderId: orderItems.orderId,
      productId: orderItems.productId,
      productName: products.name,
      qtyDus: orderItems.qtyDus,
      pricePerDusRp: orderItems.pricePerDusRp,
    })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(inArray(orderItems.orderId, orderIds))
    .orderBy(asc(products.name));
  for (const r of rows) {
    const list = map.get(r.orderId) ?? [];
    list.push({
      productId: r.productId,
      productName: r.productName,
      qtyDus: r.qtyDus,
      pricePerDusRp: r.pricePerDusRp,
      subtotalRp: r.qtyDus * r.pricePerDusRp,
    });
    map.set(r.orderId, list);
  }
  return map;
}

function orderDto(o: OrderRow, items: Awaited<ReturnType<typeof itemsFor>>) {
  const remainingRp = Math.max(0, o.amountRp - o.paidRp);
  return {
    orderId: o.id,
    customerName: o.customerName,
    orderDate: o.orderDate,
    status: o.status,
    paymentStatus: remainingRp === 0 ? ("lunas" as const) : ("bon" as const),
    totalRp: o.totalRp,
    items: items.get(o.id) ?? [],
    storeId: o.storeId,
    scheduledDeliveryDate: o.scheduledDeliveryDate,
    deliveredDate: o.deliveredDate,
    paymentMethod: o.paymentMethod,
    paidRp: o.paidRp,
    remainingRp,
    totalDus: o.totalDus,
    createdAt: jakartaIso(o.createdAt),
  };
}

export async function ordersByIds(db: Executor, where: SQL | undefined, order: SQL[] = [desc(orders.orderDate), desc(orders.createdAt)]) {
  const rows = await orderQuery(db).where(where).orderBy(...order);
  const items = await itemsFor(db, rows.map((r) => r.id));
  return rows.map((r) => orderDto(r, items));
}

export interface OrderFilter {
  status?: OrderStatus[];
  paymentStatus?: "lunas" | "bon";
  customerName?: string;
  from?: string;
  to?: string;
  storeId?: string;
  scheduledFrom?: string;
  scheduledTo?: string;
  sort?: "orderDate" | "scheduledDeliveryDate";
}

export async function listOrders(f: OrderFilter, page: Page) {
  const db = getDb();
  const conds: SQL[] = [];
  if (f.status?.length) conds.push(inArray(orders.status, f.status));
  if (f.paymentStatus === "lunas") conds.push(sql`${remainingSql} = 0`);
  if (f.paymentStatus === "bon") conds.push(sql`${remainingSql} > 0`);
  if (f.customerName) conds.push(ilike(stores.name, likeTerm(f.customerName)));
  if (f.from) conds.push(gte(orders.orderDate, f.from));
  if (f.to) conds.push(lte(orders.orderDate, f.to));
  if (f.storeId) conds.push(eq(orders.storeId, f.storeId));
  if (f.scheduledFrom) conds.push(gte(orders.scheduledDeliveryDate, f.scheduledFrom));
  if (f.scheduledTo) conds.push(lte(orders.scheduledDeliveryDate, f.scheduledTo));
  const where = conds.length ? and(...conds) : undefined;
  const sort =
    f.sort === "scheduledDeliveryDate"
      ? [sql`${orders.scheduledDeliveryDate} asc nulls last`, asc(orders.createdAt)]
      : [desc(orders.orderDate), desc(orders.createdAt)];

  const [rows, [{ total }]] = await Promise.all([
    orderQuery(db).where(where).orderBy(...sort).limit(page.limit).offset(page.offset),
    db
      .select({ total: count() })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .innerJoin(payments, eq(payments.orderId, orders.id))
      .where(where),
  ]);
  const items = await itemsFor(db, rows.map((r) => r.id));
  return { items: rows.map((r) => orderDto(r, items)), page: page.page, limit: page.limit, total: num(total) };
}

export async function getOrder(id: string, db: Executor = getDb()) {
  const [row] = await orderQuery(db).where(eq(orders.id, id)).limit(1);
  if (!row) throw notFound("Pesanan");
  const [items, entries] = await Promise.all([
    itemsFor(db, [id]),
    db.select().from(paymentEntries).where(eq(paymentEntries.paymentId, row.paymentId)).orderBy(asc(paymentEntries.createdAt)),
  ]);
  const ref = await userRefs(db, [row.createdBy, row.deliveredBy, row.cancelledBy, ...entries.flatMap((e) => [e.createdBy, e.reversedBy])]);
  return {
    ...orderDto(row, items),
    payments: entries.map((e) => ({
      paymentId: e.id,
      amountRp: e.amountRp,
      paidDate: e.paidDate,
      createdBy: ref(e.createdBy),
      reversedAt: jakartaIso(e.reversedAt),
      reversedBy: ref(e.reversedBy),
      reverseReason: e.reverseReason,
    })),
    deliveredAt: jakartaIso(row.deliveredAt),
    cancelledAt: jakartaIso(row.cancelledAt),
    createdBy: ref(row.createdBy),
    deliveredBy: ref(row.deliveredBy),
    cancelledBy: ref(row.cancelledBy),
  };
}

/* ------------------------------------------------------------ write side */

export interface OrderInput {
  storeId?: string;
  customerName?: string;
  orderDate?: string;
  scheduledDeliveryDate?: string;
  paymentMethod: PaymentMethod;
  items: { productId: string; qtyDus: number }[];
}

export async function createOrder(ctx: Ctx, input: OrderInput) {
  const orderDate = input.orderDate ?? today(ctx);
  if (input.scheduledDeliveryDate && input.scheduledDeliveryDate < orderDate) throw badFormat("scheduledDeliveryDate");

  return withUser(ctx.userId, async (tx) => {
    let store: { id: string; name: string; type: StoreType };
    if (input.storeId) {
      const [s] = await tx.select({ id: stores.id, name: stores.name, type: stores.type }).from(stores).where(eq(stores.id, input.storeId));
      if (!s) throw notFound("Toko");
      store = s;
    } else {
      if (!input.customerName) throw new ApiError(CODES.EMPTY, "customerName tidak boleh kosong.");
      store = await findOrCreateStore(tx, ctx, input.customerName);
    }

    const ids = input.items.map((i) => i.productId);
    const found = await tx.select({ id: products.id, name: products.name, price: products.pricePerDusRp }).from(products).where(inArray(products.id, ids));
    const byId = new Map(found.map((p) => [p.id, p]));
    const seen = new Set<string>();
    for (const i of input.items) {
      const p = byId.get(i.productId);
      if (!p) throw notFound("Produk");
      if (seen.has(i.productId)) throw new ApiError(CODES.FORMAT, `${p.name} dimasukkan dua kali.`);
      seen.add(i.productId);
    }
    const total = input.items.reduce((s, i) => s + i.qtyDus * byId.get(i.productId)!.price, 0);
    // [v1.5] Checked after the items so their 12 / 13 errors keep priority.
    if (input.paymentMethod === "bon" && store.type === "toko") throw new ApiError(CODES.BAD_PAYMENT_METHOD, TOKO_LUNAS_ONLY);

    const [order] = await tx
      .insert(orders)
      .values({
        storeId: store.id,
        orderDate,
        scheduledDeliveryDate: input.scheduledDeliveryDate ?? null,
        createdBy: ctx.userId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returning({ id: orders.id });
    await tx.insert(orderItems).values(
      input.items.map((i) => ({ orderId: order.id, productId: i.productId, qtyDus: i.qtyDus, pricePerDusRp: byId.get(i.productId)!.price })),
    );
    const [payment] = await tx
      .insert(payments)
      .values({ orderId: order.id, storeId: store.id, method: input.paymentMethod, amountRp: total, createdAt: ctx.now })
      .returning({ id: payments.id });
    if (input.paymentMethod === "cash") {
      await tx.insert(paymentEntries).values({ paymentId: payment.id, amountRp: total, paidDate: orderDate, createdBy: ctx.userId, createdAt: ctx.now });
    }
    return {
      orderId: order.id,
      status: "dipesan" as const,
      paymentMethod: input.paymentMethod,
      paymentStatus: input.paymentMethod === "cash" ? ("lunas" as const) : ("bon" as const),
      totalRp: total,
      storeId: store.id,
      customerName: store.name,
    };
  });
}

async function lockOrder(tx: Tx, id: string) {
  const [o] = await tx
    .select({ id: orders.id, status: orders.status, orderDate: orders.orderDate })
    .from(orders)
    .where(eq(orders.id, id))
    .for("update");
  if (!o) throw notFound("Pesanan");
  return o;
}

function assertOpen(status: OrderStatus) {
  if (status === "dikirim") throw new ApiError(CODES.ALREADY_DELIVERED, "Pesanan sudah dikirim.");
  if (status === "dibatalkan") throw new ApiError(CODES.CANCELLED, "Pesanan sudah dibatalkan.");
}

interface Shortage {
  productId: string;
  productName: string;
  needDus: number;
  haveDus: number;
}

async function computeShortages(db: Executor, orderId: string, lock: boolean): Promise<{ shortages: Shortage[]; stock: Map<string, number>; items: { productId: string; qtyDus: number }[] }> {
  const items = await db.select({ productId: orderItems.productId, qtyDus: orderItems.qtyDus }).from(orderItems).where(eq(orderItems.orderId, orderId));
  const ids = items.map((i) => i.productId).sort();
  if (lock && ids.length) {
    // Lock in id order so two deliveries can't deadlock each other.
    await db.select({ id: products.id }).from(products).where(inArray(products.id, ids)).orderBy(asc(products.id)).for("update");
  }
  const rows = ids.length
    ? await db
        .select({
          id: products.id,
          name: products.name,
          stock: sql<number>`(select coalesce(sum(m.qty_dus), 0) from ${stockMovements} m where m.product_id = "products"."id")`.mapWith(Number),
        })
        .from(products)
        .where(inArray(products.id, ids))
    : [];
  const stock = new Map(rows.map((r) => [r.id, r.stock]));
  const names = new Map(rows.map((r) => [r.id, r.name]));
  const shortages = items
    .filter((i) => i.qtyDus > (stock.get(i.productId) ?? 0))
    .map((i) => ({ productId: i.productId, productName: names.get(i.productId) ?? "Produk", needDus: i.qtyDus, haveDus: stock.get(i.productId) ?? 0 }));
  return { shortages, stock, items };
}

export async function orderShortages(orderId: string) {
  const db = getDb();
  const [o] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId));
  if (!o) throw notFound("Pesanan");
  if (o.status !== "dipesan") return { items: [] };
  return { items: (await computeShortages(db, orderId, false)).shortages };
}

export async function deliverOrder(ctx: Ctx, orderId: string, deliveryDate?: string) {
  return withUser(ctx.userId, async (tx) => {
    const order = await lockOrder(tx, orderId);
    assertOpen(order.status);
    const date = deliveryDate ?? today(ctx);
    if (date < order.orderDate) throw badFormat("deliveryDate");

    const { shortages, stock, items } = await computeShortages(tx, orderId, true);
    if (shortages.length) {
      const list = shortages.map((s) => `${s.productName} (tersedia ${s.haveDus} dus, diminta ${s.needDus} dus)`).join(", ");
      throw new ApiError(CODES.INSUFFICIENT_STOCK, `Stok tidak mencukupi untuk ${list}.`);
    }

    await tx.insert(stockMovements).values(
      items.map((i) => ({ productId: i.productId, type: "delivery" as const, qtyDus: -i.qtyDus, orderId, createdBy: ctx.userId, createdAt: ctx.now })),
    );
    await tx
      .update(orders)
      .set({ status: "dikirim", deliveredDate: date, deliveredAt: ctx.now, deliveredBy: ctx.userId })
      .where(eq(orders.id, orderId));
    return {
      orderId,
      status: "dikirim" as const,
      stockAfter: items.map((i) => ({ productId: i.productId, stockDus: (stock.get(i.productId) ?? 0) - i.qtyDus })),
    };
  });
}

export async function cancelOrder(ctx: Ctx, orderId: string) {
  return withUser(ctx.userId, async (tx) => {
    const order = await lockOrder(tx, orderId);
    assertOpen(order.status);
    await tx.update(orders).set({ status: "dibatalkan", cancelledAt: ctx.now, cancelledBy: ctx.userId }).where(eq(orders.id, orderId));
    await tx.update(payments).set({ voidedAt: ctx.now }).where(eq(payments.orderId, orderId));
    return { orderId, status: "dibatalkan" as const };
  });
}

/* ------------------------------------------------------ edits [v1.4] */

export interface OrderPatch {
  /** null clears the date. */
  scheduledDeliveryDate?: string | null;
  items?: { productId: string; qtyDus: number }[];
}

/** O4: edit a pending order. Lines already on the order keep their agreed
    price; new lines use the product's current price. The bill follows the new
    total: a cash order stays paid in full, a bon can't drop below what's paid. */
export async function updateOrder(ctx: Ctx, orderId: string, patch: OrderPatch) {
  await withUser(ctx.userId, async (tx) => {
    const order = await lockOrder(tx, orderId);
    assertOpen(order.status);

    const set: Partial<typeof orders.$inferInsert> = {};
    if (patch.scheduledDeliveryDate !== undefined) {
      if (patch.scheduledDeliveryDate !== null && patch.scheduledDeliveryDate < order.orderDate) throw badFormat("scheduledDeliveryDate");
      set.scheduledDeliveryDate = patch.scheduledDeliveryDate;
    }

    if (patch.items) {
      const ids = patch.items.map((i) => i.productId);
      const found = await tx.select({ id: products.id, name: products.name, price: products.pricePerDusRp }).from(products).where(inArray(products.id, ids));
      const byId = new Map(found.map((p) => [p.id, p]));
      const current = await tx.select({ productId: orderItems.productId, price: orderItems.pricePerDusRp }).from(orderItems).where(eq(orderItems.orderId, orderId));
      const agreed = new Map(current.map((i) => [i.productId, i.price]));
      const seen = new Set<string>();
      const lines = patch.items.map((i) => {
        const p = byId.get(i.productId);
        if (!p) throw notFound("Produk");
        if (seen.has(i.productId)) throw new ApiError(CODES.FORMAT, `${p.name} dimasukkan dua kali.`);
        seen.add(i.productId);
        return { orderId, productId: i.productId, qtyDus: i.qtyDus, pricePerDusRp: agreed.get(i.productId) ?? p.price };
      });
      const total = lines.reduce((s, l) => s + l.qtyDus * l.pricePerDusRp, 0);

      const [pay] = await tx
        .select({ id: payments.id, method: payments.method })
        .from(payments)
        .where(eq(payments.orderId, orderId))
        .for("update");
      const entries = await tx.select({ id: paymentEntries.id, amountRp: paymentEntries.amountRp }).from(paymentEntries).where(and(eq(paymentEntries.paymentId, pay.id), isNull(paymentEntries.reversedAt)));
      const paid = entries.reduce((s, e) => s + e.amountRp, 0);

      if (pay.method === "cash" && entries.length === 1) {
        // Cash is paid in full when ordered, so the paid amount moves with the total.
        await tx.update(paymentEntries).set({ amountRp: total }).where(eq(paymentEntries.id, entries[0].id));
      } else if (paid > total) {
        throw new ApiError(CODES.OVERPAY, `Total baru lebih kecil dari yang sudah dibayar (Rp${paid.toLocaleString("id-ID")}).`);
      }
      await tx.update(payments).set({ amountRp: total }).where(eq(payments.id, pay.id));
      await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));
      await tx.insert(orderItems).values(lines);
      // Bump updated_at even when only the items changed.
      set.updatedAt = ctx.now;
    }

    if (Object.keys(set).length) await tx.update(orders).set(set).where(eq(orders.id, orderId));
  });
  return getOrder(orderId);
}

/** O5: undo a delivery. Stock comes back as positive `delivery` movements with a
    note, so the history shows both the delivery and its reversal. The bill was
    created with the order (3.7), not by the delivery, so it is left as is. */
export async function revertDelivery(ctx: Ctx, orderId: string) {
  return withUser(ctx.userId, async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.status === "dipesan") throw new ApiError(CODES.ALREADY_DELIVERED, "Pesanan belum dikirim, tidak ada pengiriman untuk diurungkan.");
    if (order.status === "dibatalkan") throw new ApiError(CODES.CANCELLED, "Pesanan sudah dibatalkan.");

    // Net per product, so deliver → revert → deliver → revert stays balanced.
    const net = await tx
      .select({ productId: stockMovements.productId, qty: sql<number>`sum(${stockMovements.qtyDus})`.mapWith(Number) })
      .from(stockMovements)
      .where(and(eq(stockMovements.orderId, orderId), eq(stockMovements.type, "delivery")))
      .groupBy(stockMovements.productId)
      .orderBy(asc(stockMovements.productId));
    const toReturn = net.filter((n) => n.qty < 0);
    if (toReturn.length) {
      // Same lock order as deliverOrder, so the two can't deadlock.
      await tx.select({ id: products.id }).from(products).where(inArray(products.id, toReturn.map((n) => n.productId))).orderBy(asc(products.id)).for("update");
      await tx.insert(stockMovements).values(
        toReturn.map((n) => ({ productId: n.productId, type: "delivery" as const, qtyDus: -n.qty, orderId, note: "Pengiriman dibatalkan", createdBy: ctx.userId, createdAt: ctx.now })),
      );
    }
    await tx.update(orders).set({ status: "dipesan", deliveredDate: null, deliveredAt: null, deliveredBy: null }).where(eq(orders.id, orderId));

    const stock = toReturn.length
      ? await tx
          .select({ productId: stockMovements.productId, stockDus: sql<number>`sum(${stockMovements.qtyDus})`.mapWith(Number) })
          .from(stockMovements)
          .where(inArray(stockMovements.productId, toReturn.map((n) => n.productId)))
          .groupBy(stockMovements.productId)
          .orderBy(asc(stockMovements.productId))
      : [];
    return { orderId, status: "dipesan" as const, stockAfter: stock };
  });
}

/** O6: reopen a cancelled order. No stock change; the bill voided by the
    cancel becomes payable again. */
export async function reopenOrder(ctx: Ctx, orderId: string) {
  return withUser(ctx.userId, async (tx) => {
    const order = await lockOrder(tx, orderId);
    if (order.status === "dikirim") throw new ApiError(CODES.ALREADY_DELIVERED, "Pesanan sudah dikirim.");
    if (order.status === "dipesan") throw new ApiError(CODES.CANCELLED, "Pesanan belum dibatalkan, tidak ada yang dibuka kembali.");
    await tx.update(orders).set({ status: "dipesan", cancelledAt: null, cancelledBy: null }).where(eq(orders.id, orderId));
    await tx.update(payments).set({ voidedAt: null }).where(eq(payments.orderId, orderId));
    return { orderId, status: "dipesan" as const };
  });
}
