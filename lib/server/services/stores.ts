import { and, asc, count, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { getDb, schema, withUser, type Executor, type Tx } from "@/lib/db";
import { ApiError, CODES, notFound, type Page } from "../http";
import type { Ctx } from "../route";
import { daysBetween, jakartaIso } from "../time";
import { ci, hasHistory, likeTerm, num, rethrowDuplicate, rethrowHasHistory, today } from "./common";

const { stores, paymentBalances, orders, payments } = schema;

const DUPLICATES = { stores_name_key: "Toko dengan nama ini sudah ada." };

/** [v1.5] toko pays lunas only; agen may also take bon (tempo). */
export const STORE_TYPES = ["toko", "agen"] as const;
export type StoreType = (typeof STORE_TYPES)[number];

/** Digits only: strips spaces, dashes, dots, brackets and "+"; 62… becomes 0…. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw.trim() === "") return null;
  let digits = raw.replace(/[\s\-.()+]/g, "");
  if (digits.startsWith("62")) digits = "0" + digits.slice(2);
  if (!/^[0-9]{8,15}$/.test(digits)) throw new ApiError(CODES.FORMAT, "Nomor telepon tidak valid.");
  return digits;
}

/* Unpaid bon per store, from non-voided payments with something left to pay. */
const openBons = new QueryBuilder()
  .select({
    storeId: paymentBalances.storeId,
    outstandingRp: sql<number>`sum(${paymentBalances.remainingRp})`.as("outstanding_rp"),
    openBonCount: sql<number>`count(*)`.as("open_bon_count"),
    oldestOrderDate: sql<string>`min(${orders.orderDate})`.as("oldest_order_date"),
  })
  .from(paymentBalances)
  .innerJoin(orders, eq(orders.id, paymentBalances.orderId))
  .where(sql`${paymentBalances.remainingRp} > 0`)
  .groupBy(paymentBalances.storeId)
  .as("open_bons");

function storeQuery(db: Executor) {
  return db
    .select({
      id: stores.id,
      code: stores.code,
      name: stores.name,
      area: stores.area,
      phone: stores.phone,
      notes: stores.notes,
      type: stores.type,
      archived: stores.archived,
      createdAt: stores.createdAt,
      outstandingRp: sql<number>`coalesce(${openBons.outstandingRp}, 0)`.mapWith(Number),
      openBonCount: sql<number>`coalesce(${openBons.openBonCount}, 0)`.mapWith(Number),
      oldestOrderDate: openBons.oldestOrderDate,
    })
    .from(stores)
    .leftJoin(openBons, eq(openBons.storeId, stores.id));
}

type StoreRow = Awaited<ReturnType<ReturnType<typeof storeQuery>["execute"]>>[number];

function storeDto(s: StoreRow, ctx: Ctx) {
  return {
    storeId: s.id,
    code: s.code,
    name: s.name,
    area: s.area,
    phone: s.phone,
    notes: s.notes,
    type: s.type,
    outstandingRp: s.outstandingRp,
    openBonCount: s.openBonCount,
    oldestBonDays: s.oldestOrderDate ? daysBetween(s.oldestOrderDate, today(ctx)) : 0,
    archived: s.archived,
  };
}

export interface StoreFilter {
  search?: string;
  hasBon?: boolean;
  /** [v1.4] false = active only, true = archived only, undefined = all. */
  archived?: boolean;
  /** [v1.5] only this store type. */
  type?: StoreType;
}

export async function listStores(ctx: Ctx, f: StoreFilter, page: Page) {
  const db = getDb();
  const conds: SQL[] = [];
  if (f.search) {
    const term = likeTerm(f.search);
    conds.push(or(ilike(stores.name, term), ilike(stores.area, term), ilike(stores.code, term))!);
  }
  if (f.hasBon === true) conds.push(sql`coalesce(${openBons.outstandingRp}, 0) > 0`);
  if (f.hasBon === false) conds.push(sql`coalesce(${openBons.outstandingRp}, 0) = 0`);
  if (f.archived !== undefined) conds.push(eq(stores.archived, f.archived));
  if (f.type) conds.push(eq(stores.type, f.type));
  const where = conds.length ? and(...conds) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    storeQuery(db).where(where).orderBy(asc(sql`lower(${stores.name})`)).limit(page.limit).offset(page.offset),
    db.select({ total: count() }).from(stores).leftJoin(openBons, eq(openBons.storeId, stores.id)).where(where),
  ]);
  return { items: rows.map((r) => storeDto(r, ctx)), page: page.page, limit: page.limit, total: num(total) };
}

export async function getStore(ctx: Ctx, id: string, db: Executor = getDb()) {
  const [row] = await storeQuery(db).where(eq(stores.id, id)).limit(1);
  if (!row) throw notFound("Toko");
  return { ...storeDto(row, ctx), createdAt: jakartaIso(row.createdAt) };
}

export interface StoreInput {
  name: string;
  area?: string;
  phone?: string | null;
  notes?: string | null;
  /** [v1.5] default toko. */
  type?: StoreType;
}

export async function createStore(ctx: Ctx, input: StoreInput) {
  const phone = normalizePhone(input.phone);
  try {
    const [row] = await withUser(ctx.userId, (tx) =>
      tx
        .insert(stores)
        .values({ name: input.name, area: input.area ?? "", phone, notes: input.notes || null, type: input.type ?? "toko", createdAt: ctx.now, updatedAt: ctx.now })
        .returning({ id: stores.id }),
    );
    return getStore(ctx, row.id);
  } catch (err) {
    rethrowDuplicate(err, DUPLICATES);
  }
}

export async function updateStore(ctx: Ctx, id: string, patch: Partial<StoreInput> & { archived?: boolean }) {
  const set: Partial<typeof stores.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.area !== undefined) set.area = patch.area;
  if (patch.phone !== undefined) set.phone = normalizePhone(patch.phone);
  if (patch.notes !== undefined) set.notes = patch.notes || null;
  if (patch.archived !== undefined) set.archived = patch.archived;
  // agen → toko is allowed with open bon: it only blocks new bon orders, old bon stays payable.
  if (patch.type !== undefined) set.type = patch.type;
  try {
    await withUser(ctx.userId, async (tx) => {
      const [exists] = await tx.select({ id: stores.id }).from(stores).where(eq(stores.id, id));
      if (!exists) throw notFound("Toko");
      if (Object.keys(set).length) await tx.update(stores).set(set).where(eq(stores.id, id));
    });
  } catch (err) {
    rethrowDuplicate(err, DUPLICATES);
  }
  return getStore(ctx, id);
}

const STORE_HAS_HISTORY = "Toko punya riwayat pesanan. Arsipkan saja agar riwayat tetap utuh.";

/** T7 [v1.4]: permanent delete, only for a store with no orders and no payments. */
export async function deleteStore(ctx: Ctx, id: string) {
  try {
    return await withUser(ctx.userId, async (tx) => {
      const [exists] = await tx.select({ id: stores.id }).from(stores).where(eq(stores.id, id)).for("update");
      if (!exists) throw notFound("Toko");
      const [order] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.storeId, id)).limit(1);
      const [payment] = await tx.select({ id: payments.id }).from(payments).where(eq(payments.storeId, id)).limit(1);
      if (order || payment) throw hasHistory(STORE_HAS_HISTORY);
      await tx.delete(stores).where(eq(stores.id, id));
      return { storeId: id };
    });
  } catch (err) {
    rethrowHasHistory(err, STORE_HAS_HISTORY);
  }
}

/** Store for an order's `customerName`: matched case-insensitively, created (as toko) if new. */
export async function findOrCreateStore(tx: Tx, ctx: Ctx, name: string) {
  const find = () => tx.select({ id: stores.id, name: stores.name, type: stores.type }).from(stores).where(ci(stores.name, name)).limit(1);
  const [existing] = await find();
  if (existing) return existing;
  await tx.insert(stores).values({ name, createdAt: ctx.now, updatedAt: ctx.now }).onConflictDoNothing();
  const [created] = await find();
  if (!created) throw new Error("store insert failed");
  return created;
}
