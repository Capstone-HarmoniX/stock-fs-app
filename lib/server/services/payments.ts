import { and, asc, count, desc, eq, ilike, isNull, sql, type SQL } from "drizzle-orm";
import { getDb, schema, withUser, type Executor, type Tx } from "@/lib/db";
import { ApiError, CODES, notFound, type Page } from "../http";
import type { Ctx } from "../route";
import { daysBetween } from "../time";
import { likeTerm, num, pgError, today } from "./common";

const { orders, payments, paymentEntries, paymentBalances, stores } = schema;

const alreadyPaid = () => new ApiError(CODES.ALREADY_PAID, "Pesanan sudah lunas.");
const cancelled = () => new ApiError(CODES.CANCELLED, "Pesanan sudah dibatalkan.");

/** Total unpaid bon across all stores (team contract `totalBonRp`). */
export async function totalBonRp(db: Executor = getDb()): Promise<number> {
  const [row] = await db
    .select({ t: sql<number>`coalesce(sum(${paymentBalances.remainingRp}), 0)`.mapWith(Number) })
    .from(paymentBalances)
    .where(sql`${paymentBalances.remainingRp} > 0`);
  return row.t;
}

async function paidSoFar(tx: Tx, paymentId: string): Promise<number> {
  const [row] = await tx
    .select({ s: sql<number>`coalesce(sum(${paymentEntries.amountRp}), 0)`.mapWith(Number) })
    .from(paymentEntries)
    .where(and(eq(paymentEntries.paymentId, paymentId), isNull(paymentEntries.reversedAt)));
  return row.s;
}

/** Lock an order's payment row and return what is left to pay. */
async function lockOrderPayment(tx: Tx, orderId: string) {
  const [row] = await tx
    .select({ status: orders.status, paymentId: payments.id, amountRp: payments.amountRp, voidedAt: payments.voidedAt })
    .from(orders)
    .innerJoin(payments, eq(payments.orderId, orders.id))
    .where(eq(orders.id, orderId))
    .for("update");
  if (!row) throw notFound("Pesanan");
  if (row.status === "dibatalkan" || row.voidedAt) throw cancelled();
  const paid = await paidSoFar(tx, row.paymentId);
  return { ...row, paid, remaining: row.amountRp - paid };
}

async function insertEntry(tx: Tx, ctx: Ctx, paymentId: string, amountRp: number, paidDate: string) {
  try {
    await tx.insert(paymentEntries).values({ paymentId, amountRp, paidDate, createdBy: ctx.userId, createdAt: ctx.now });
  } catch (err) {
    const { hint } = pgError(err);
    if (hint === "payment_overpaid") throw new ApiError(CODES.OVERPAY, "Jumlah bayar melebihi sisa bon.");
    if (hint === "payment_voided") throw cancelled();
    throw err;
  }
}

/** [v1.6] Owner only: reverse one payment entry, or all active entries of an order.
    Entries are kept (with who/when/why) but stop counting as paid, so the order
    goes back to bon and the money shows up in receivables again. */
export async function reversePayment(ctx: Ctx, user: { role: string }, orderId: string, input: { paymentId?: string; reason: string }) {
  if (user.role !== "owner") throw new ApiError(CODES.FORBIDDEN, "Hanya owner yang boleh membatalkan pembayaran.");
  return withUser(ctx.userId, async (tx) => {
    const p = await lockOrderPayment(tx, orderId);
    const conds = [eq(paymentEntries.paymentId, p.paymentId), isNull(paymentEntries.reversedAt)];
    if (input.paymentId) conds.push(eq(paymentEntries.id, input.paymentId));
    const reversed = await tx
      .update(paymentEntries)
      .set({ reversedAt: ctx.now, reversedBy: ctx.userId, reverseReason: input.reason })
      .where(and(...conds))
      .returning({ id: paymentEntries.id });
    if (reversed.length === 0) {
      if (input.paymentId) throw notFound("Pembayaran");
      throw new ApiError(CODES.NO_CHANGE, "Tidak ada pembayaran yang bisa dibatalkan.");
    }
    const paidRp = await paidSoFar(tx, p.paymentId);
    const remainingRp = p.amountRp - paidRp;
    return {
      orderId,
      reversedCount: reversed.length,
      paymentStatus: remainingRp === 0 ? ("lunas" as const) : ("bon" as const),
      paidRp,
      remainingRp,
      totalBonRp: await totalBonRp(tx),
    };
  });
}

/** 3.10: pay off the whole remaining bon. */
export async function payInFull(ctx: Ctx, orderId: string, paidDate?: string) {
  return withUser(ctx.userId, async (tx) => {
    const p = await lockOrderPayment(tx, orderId);
    if (p.remaining <= 0) throw alreadyPaid();
    await insertEntry(tx, ctx, p.paymentId, p.remaining, paidDate ?? today(ctx));
    return { orderId, paymentStatus: "lunas" as const, totalBonRp: await totalBonRp(tx) };
  });
}

/** B1: partial (or full) payment of one bon. */
export async function payPart(ctx: Ctx, orderId: string, amountRp: number, paidDate?: string) {
  return withUser(ctx.userId, async (tx) => {
    const p = await lockOrderPayment(tx, orderId);
    if (p.remaining <= 0) throw alreadyPaid();
    if (amountRp > p.remaining) throw new ApiError(CODES.OVERPAY, "Jumlah bayar melebihi sisa bon.");
    await insertEntry(tx, ctx, p.paymentId, amountRp, paidDate ?? today(ctx));
    const remainingRp = p.remaining - amountRp;
    return {
      orderId,
      paymentStatus: remainingRp === 0 ? ("lunas" as const) : ("bon" as const),
      paidRp: p.paid + amountRp,
      remainingRp,
      totalBonRp: await totalBonRp(tx),
    };
  });
}

/** B2: one amount split across a store's open bons, oldest order first. */
export async function payStore(ctx: Ctx, storeId: string, amountRp: number, paidDate?: string) {
  return withUser(ctx.userId, async (tx) => {
    const [store] = await tx.select({ id: stores.id }).from(stores).where(eq(stores.id, storeId));
    if (!store) throw notFound("Toko");
    const open = await tx
      .select({ orderId: payments.orderId, paymentId: payments.id, amountRp: payments.amountRp })
      .from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .where(and(eq(payments.storeId, storeId), isNull(payments.voidedAt)))
      .orderBy(asc(orders.orderDate), asc(payments.createdAt))
      .for("update", { of: payments });

    const withLeft = [];
    for (const p of open) {
      const paid = await paidSoFar(tx, p.paymentId);
      if (p.amountRp - paid > 0) withLeft.push({ ...p, paid, remaining: p.amountRp - paid });
    }
    const total = withLeft.reduce((s, p) => s + p.remaining, 0);
    if (total === 0) throw new ApiError(CODES.ALREADY_PAID, "Semua bon toko ini sudah lunas.");
    if (amountRp > total) throw new ApiError(CODES.OVERPAY, "Jumlah bayar melebihi total bon toko.");

    const date = paidDate ?? today(ctx);
    let left = amountRp;
    const touched = [];
    for (const p of withLeft) {
      if (left === 0) break;
      const pay = Math.min(left, p.remaining);
      await insertEntry(tx, ctx, p.paymentId, pay, date);
      left -= pay;
      const remainingRp = p.remaining - pay;
      touched.push({ orderId: p.orderId, paidRp: p.paid + pay, remainingRp, paymentStatus: remainingRp === 0 ? "lunas" : "bon" });
    }
    return { storeId, outstandingRp: total - amountRp, orders: touched };
  });
}

/* ------------------------------------------------------------ receivables */

/** 3.11: one row per unpaid order, oldest first. */
export async function listReceivables(ctx: Ctx, f: { storeId?: string }, page: Page) {
  const db = getDb();
  const conds: SQL[] = [sql`${paymentBalances.remainingRp} > 0`];
  if (f.storeId) conds.push(eq(paymentBalances.storeId, f.storeId));
  const where = and(...conds);
  const [rows, [{ total }], totalBon] = await Promise.all([
    db
      .select({
        orderId: paymentBalances.orderId,
        storeId: paymentBalances.storeId,
        customerName: stores.name,
        amountRp: paymentBalances.amountRp,
        paidRp: paymentBalances.paidRp,
        remainingRp: paymentBalances.remainingRp,
        orderDate: orders.orderDate,
        status: orders.status,
      })
      .from(paymentBalances)
      .innerJoin(orders, eq(orders.id, paymentBalances.orderId))
      .innerJoin(stores, eq(stores.id, paymentBalances.storeId))
      .where(where)
      .orderBy(asc(orders.orderDate), asc(paymentBalances.createdAt))
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: count() }).from(paymentBalances).where(where),
    f.storeId
      ? db
          .select({ t: sql<number>`coalesce(sum(${paymentBalances.remainingRp}), 0)`.mapWith(Number) })
          .from(paymentBalances)
          .where(where)
          .then((r) => r[0].t)
      : totalBonRp(db),
  ]);
  const d = today(ctx);
  return {
    totalBonRp: totalBon,
    items: rows.map((r) => ({
      orderId: r.orderId,
      customerName: r.customerName,
      amountRp: num(r.amountRp),
      orderDate: r.orderDate,
      storeId: r.storeId,
      paidRp: num(r.paidRp),
      remainingRp: num(r.remainingRp),
      ageDays: daysBetween(r.orderDate, d),
      status: r.status,
    })),
    page: page.page,
    limit: page.limit,
    total: num(total),
  };
}

/** B3: bon screen, one row per store. */
export async function receivablesByStore(ctx: Ctx, f: { search?: string }, page: Page) {
  const db = getDb();
  const outstanding = sql<number>`sum(${paymentBalances.remainingRp})`.mapWith(Number);
  const conds: SQL[] = [sql`${paymentBalances.remainingRp} > 0`];
  if (f.search) conds.push(ilike(stores.name, likeTerm(f.search)));
  const where = and(...conds);
  const grouped = db
    .select({
      storeId: stores.id,
      customerName: stores.name,
      area: stores.area,
      outstandingRp: outstanding,
      openBonCount: sql<number>`count(*)`.mapWith(Number),
      oldestOrderDate: sql<string>`min(${orders.orderDate})`,
    })
    .from(paymentBalances)
    .innerJoin(stores, eq(stores.id, paymentBalances.storeId))
    .innerJoin(orders, eq(orders.id, paymentBalances.orderId))
    .where(where)
    .groupBy(stores.id);
  const [rows, [{ total }], totalBon] = await Promise.all([
    grouped.orderBy(desc(outstanding), asc(stores.name)).limit(page.limit).offset(page.offset),
    db
      .select({ total: sql<number>`count(distinct ${paymentBalances.storeId})`.mapWith(Number) })
      .from(paymentBalances)
      .innerJoin(stores, eq(stores.id, paymentBalances.storeId))
      .where(where),
    totalBonRp(db),
  ]);
  const d = today(ctx);
  return {
    totalBonRp: totalBon,
    items: rows.map((r) => ({
      storeId: r.storeId,
      customerName: r.customerName,
      area: r.area,
      outstandingRp: r.outstandingRp,
      openBonCount: r.openBonCount,
      oldestBonDays: daysBetween(String(r.oldestOrderDate), d),
    })),
    page: page.page,
    limit: page.limit,
    total,
  };
}
