import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema, withUser, type Executor, type Tx } from "@/lib/db";
import { ApiError, CODES, notFound, type Page } from "../http";
import type { Ctx } from "../route";
import { jakartaIso } from "../time";
import { ci, hasHistory, likeTerm, num, rethrowDuplicate, rethrowHasHistory, userRefs } from "./common";

const { categories, products, productStock, stockMovements, orders, orderItems, stores } = schema;

const DUPLICATES = {
  products_name_key: "Produk dengan nama ini sudah ada.",
  categories_name_key: "Kategori dengan nama ini sudah ada.",
};

/* ============================================================ categories */

export async function listCategories() {
  const rows = await getDb()
    .select({
      categoryId: categories.id,
      name: categories.name,
      productCount: sql<number>`(select count(*) from ${products} p where p.category_id = "categories"."id")`.mapWith(Number),
    })
    .from(categories)
    .orderBy(asc(sql`lower(${categories.name})`));
  return { items: rows };
}

async function findCategory(db: Executor, name: string) {
  const [row] = await db.select().from(categories).where(ci(categories.name, name)).limit(1);
  return row;
}

/** Category by name, created on the fly (team contract sends `category` as a name). */
export async function findOrCreateCategory(tx: Tx, name: string): Promise<string> {
  const existing = await findCategory(tx, name);
  if (existing) return existing.id;
  await tx.insert(categories).values({ name }).onConflictDoNothing();
  const created = await findCategory(tx, name);
  if (!created) throw new Error("category insert failed");
  return created.id;
}

export async function createCategory(ctx: Ctx, name: string) {
  try {
    const [row] = await withUser(ctx.userId, (tx) =>
      tx.insert(categories).values({ name, createdAt: ctx.now, updatedAt: ctx.now }).returning(),
    );
    return { categoryId: row.id, name: row.name };
  } catch (err) {
    rethrowDuplicate(err, DUPLICATES);
  }
}

export async function renameCategory(ctx: Ctx, id: string, name: string) {
  try {
    const [row] = await withUser(ctx.userId, (tx) =>
      tx.update(categories).set({ name }).where(eq(categories.id, id)).returning(),
    );
    if (!row) throw notFound("Kategori");
    return { categoryId: row.id, name: row.name };
  } catch (err) {
    rethrowDuplicate(err, DUPLICATES);
  }
}

/* ============================================================== products */

const stockDus = sql<number>`coalesce(${productStock.stockDus}, 0)`.mapWith(Number);
const reservedDus = sql<number>`coalesce(${productStock.reservedDus}, 0)`.mapWith(Number);

const productColumns = {
  id: products.id,
  name: products.name,
  categoryId: products.categoryId,
  category: categories.name,
  pricePerDusRp: products.pricePerDusRp,
  minStockDus: products.minStockDus,
  archived: products.archived,
  stockDus,
  reservedDus,
  createdAt: products.createdAt,
  updatedAt: products.updatedAt,
  createdBy: products.createdBy,
  updatedBy: products.updatedBy,
};

type ProductRow = {
  id: string;
  name: string;
  categoryId: string;
  category: string;
  pricePerDusRp: number;
  minStockDus: number;
  archived: boolean;
  stockDus: number;
  reservedDus: number;
};

export type StockStatus = "aman" | "menipis" | "habis";

/** Same rule as the FE's lib/domain.ts stockStatus(). */
export function stockStatus(stock: number, minStockDus: number): StockStatus {
  if (stock <= 0) return "habis";
  if (stock < minStockDus) return "menipis";
  return "aman";
}

/** Product as returned by 3.2 (v1.2 fields + v1.3 extras). */
export function productDto(p: ProductRow) {
  return {
    productId: p.id,
    name: p.name,
    category: p.category,
    unit: "dus" as const,
    stockDus: p.stockDus,
    minStockDus: p.minStockDus,
    pricePerDusRp: p.pricePerDusRp,
    lowStock: p.stockDus < p.minStockDus,
    categoryId: p.categoryId,
    reservedDus: p.reservedDus,
    availableDus: p.stockDus - p.reservedDus,
    stockStatus: stockStatus(p.stockDus, p.minStockDus),
    archived: p.archived,
  };
}

function productQuery(db: Executor) {
  return db
    .select(productColumns)
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(productStock, eq(productStock.productId, products.id));
}

export interface ProductFilter {
  category?: string;
  categoryId?: string;
  search?: string;
  lowStock?: boolean;
  /** [v1.4] false = active only, true = archived only, undefined = all. */
  archived?: boolean;
}

function productWhere(f: ProductFilter): SQL | undefined {
  const conds: SQL[] = [];
  if (f.category) conds.push(ci(categories.name, f.category));
  if (f.categoryId) conds.push(eq(products.categoryId, f.categoryId));
  if (f.search) {
    const term = likeTerm(f.search);
    conds.push(or(ilike(products.name, term), ilike(categories.name, term))!);
  }
  if (f.lowStock === true) conds.push(sql`coalesce(${productStock.stockDus}, 0) < ${products.minStockDus}`);
  if (f.lowStock === false) conds.push(sql`coalesce(${productStock.stockDus}, 0) >= ${products.minStockDus}`);
  if (f.archived !== undefined) conds.push(eq(products.archived, f.archived));
  return conds.length ? and(...conds) : undefined;
}

export async function listProducts(f: ProductFilter, page: Page) {
  const db = getDb();
  const where = productWhere(f);
  const [rows, [{ total }]] = await Promise.all([
    productQuery(db)
      .where(where)
      .orderBy(asc(sql`lower(${products.name})`))
      .limit(page.limit)
      .offset(page.offset),
    db
      .select({ total: count() })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .leftJoin(productStock, eq(productStock.productId, products.id))
      .where(where),
  ]);
  return { items: rows.map(productDto), page: page.page, limit: page.limit, total };
}

/** Every product with stock, for dashboard / predictions / chat context. */
export async function allProducts(db: Executor = getDb(), category?: string) {
  const rows = await productQuery(db)
    .where(category ? ci(categories.name, category) : undefined)
    .orderBy(asc(sql`lower(${products.name})`));
  return rows.map(productDto);
}

export async function getProduct(id: string, db: Executor = getDb()) {
  const [row] = await productQuery(db).where(eq(products.id, id)).limit(1);
  if (!row) throw notFound("Produk");
  const ref = await userRefs(db, [row.createdBy, row.updatedBy]);
  return {
    ...productDto(row),
    createdAt: jakartaIso(row.createdAt),
    updatedAt: jakartaIso(row.updatedAt),
    createdBy: ref(row.createdBy),
    updatedBy: ref(row.updatedBy),
  };
}

export interface ProductInput {
  name: string;
  category: string;
  pricePerDusRp: number;
  minStockDus?: number;
}

export async function createProduct(ctx: Ctx, input: ProductInput, initialStockDus: number) {
  try {
    return await withUser(ctx.userId, async (tx) => {
      const categoryId = await findOrCreateCategory(tx, input.category);
      const [p] = await tx
        .insert(products)
        .values({
          name: input.name,
          categoryId,
          pricePerDusRp: input.pricePerDusRp,
          minStockDus: input.minStockDus ?? 0,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .returning({ id: products.id });
      if (initialStockDus > 0) {
        await tx.insert(stockMovements).values({
          productId: p.id,
          type: "initial",
          qtyDus: initialStockDus,
          note: "Stok awal",
          createdBy: ctx.userId,
          createdAt: ctx.now,
        });
      }
      return { productId: p.id, stockDus: initialStockDus };
    });
  } catch (err) {
    rethrowDuplicate(err, DUPLICATES);
  }
}

export async function updateProduct(ctx: Ctx, id: string, patch: Partial<ProductInput> & { archived?: boolean }) {
  try {
    await withUser(ctx.userId, async (tx) => {
      const [exists] = await tx.select({ id: products.id }).from(products).where(eq(products.id, id)).for("update");
      if (!exists) throw notFound("Produk");
      const set: Partial<typeof products.$inferInsert> = {};
      if (patch.name !== undefined) set.name = patch.name;
      if (patch.pricePerDusRp !== undefined) set.pricePerDusRp = patch.pricePerDusRp;
      if (patch.minStockDus !== undefined) set.minStockDus = patch.minStockDus;
      if (patch.archived !== undefined) set.archived = patch.archived;
      if (patch.category !== undefined) set.categoryId = await findOrCreateCategory(tx, patch.category);
      if (Object.keys(set).length) await tx.update(products).set(set).where(eq(products.id, id));
    });
  } catch (err) {
    rethrowDuplicate(err, DUPLICATES);
  }
  return getProduct(id);
}

const PRODUCT_HAS_ORDERS = "Produk sudah pernah masuk pesanan. Arsipkan saja agar riwayat tetap utuh.";

/** P5 [v1.4]: permanent delete, only for a product that was never in an order.
    Its stock movements (initial / in / out / adjust) go with it. */
export async function deleteProduct(ctx: Ctx, id: string) {
  try {
    return await withUser(ctx.userId, async (tx) => {
      await lockProduct(tx, id);
      const [used] = await tx.select({ orderId: orderItems.orderId }).from(orderItems).where(eq(orderItems.productId, id)).limit(1);
      if (used) throw hasHistory(PRODUCT_HAS_ORDERS);
      await tx.delete(stockMovements).where(eq(stockMovements.productId, id));
      await tx.delete(products).where(eq(products.id, id));
      return { productId: id };
    });
  } catch (err) {
    rethrowHasHistory(err, PRODUCT_HAS_ORDERS);
  }
}

/* ================================================================= stock */

async function lockProduct(tx: Tx, id: string) {
  const [p] = await tx.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, id)).for("update");
  if (!p) throw notFound("Produk");
  return p;
}

export async function currentStock(db: Executor, productId: string): Promise<number> {
  const [row] = await db
    .select({ s: sql<number>`coalesce(sum(${stockMovements.qtyDus}), 0)`.mapWith(Number) })
    .from(stockMovements)
    .where(eq(stockMovements.productId, productId));
  return row.s;
}

export async function stockIn(ctx: Ctx, productId: string, qtyDus: number, note?: string) {
  return withUser(ctx.userId, async (tx) => {
    await lockProduct(tx, productId);
    const [m] = await tx
      .insert(stockMovements)
      .values({ productId, type: "in", qtyDus, note: note || null, createdBy: ctx.userId, createdAt: ctx.now })
      .returning({ id: stockMovements.id });
    return { productId, stockDus: await currentStock(tx, productId), movementId: m.id };
  });
}

export async function stockOut(ctx: Ctx, productId: string, qtyDus: number, note?: string) {
  return withUser(ctx.userId, async (tx) => {
    const p = await lockProduct(tx, productId);
    const have = await currentStock(tx, productId);
    if (qtyDus > have) {
      throw new ApiError(CODES.INSUFFICIENT_STOCK, `Stok tidak mencukupi untuk ${p.name} (tersedia ${have} dus, diminta ${qtyDus} dus).`);
    }
    const [m] = await tx
      .insert(stockMovements)
      .values({ productId, type: "out", qtyDus: -qtyDus, note: note || null, createdBy: ctx.userId, createdAt: ctx.now })
      .returning({ id: stockMovements.id });
    return { productId, stockDus: have - qtyDus, movementId: m.id };
  });
}

/** Friday recount: record the difference between counted and recorded stock. */
export async function adjustStock(ctx: Ctx, productId: string, countedDus: number, note?: string) {
  return withUser(ctx.userId, async (tx) => {
    await lockProduct(tx, productId);
    const have = await currentStock(tx, productId);
    const diff = countedDus - have;
    if (diff === 0) throw new ApiError(CODES.NO_CHANGE, "Hasil hitung sama dengan stok tercatat, tidak ada yang diubah.");
    const [m] = await tx
      .insert(stockMovements)
      .values({ productId, type: "adjust", qtyDus: diff, note: note || "Hitung ulang stok", createdBy: ctx.userId, createdAt: ctx.now })
      .returning({ id: stockMovements.id });
    return { productId, stockDus: countedDus, movementId: m.id, diffDus: diff };
  });
}

export const MOVEMENT_SOURCES = ["initial", "in", "out", "delivery", "adjust"] as const;
export type MovementSource = (typeof MOVEMENT_SOURCES)[number];

export interface MovementFilter {
  productId?: string;
  from?: string;
  to?: string;
  source?: MovementSource[];
}

export async function listMovements(f: MovementFilter, page: Page) {
  const db = getDb();
  const conds: SQL[] = [];
  if (f.productId) conds.push(eq(stockMovements.productId, f.productId));
  // Dates are Jakarta calendar days.
  if (f.from) conds.push(gte(sql`(${stockMovements.createdAt} at time zone 'Asia/Jakarta')::date`, f.from));
  if (f.to) conds.push(lte(sql`(${stockMovements.createdAt} at time zone 'Asia/Jakarta')::date`, f.to));
  if (f.source?.length) conds.push(inArray(stockMovements.type, f.source));
  const where = conds.length ? and(...conds) : undefined;

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: stockMovements.id,
        productId: stockMovements.productId,
        productName: products.name,
        type: stockMovements.type,
        qtyDus: stockMovements.qtyDus,
        orderId: stockMovements.orderId,
        customerName: stores.name,
        note: stockMovements.note,
        createdBy: stockMovements.createdBy,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .innerJoin(products, eq(products.id, stockMovements.productId))
      .leftJoin(orders, eq(orders.id, stockMovements.orderId))
      .leftJoin(stores, eq(stores.id, orders.storeId))
      .where(where)
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: count() }).from(stockMovements).where(where),
  ]);
  const ref = await userRefs(db, rows.map((r) => r.createdBy));
  return {
    items: rows.map((r) => ({
      movementId: r.id,
      productId: r.productId,
      type: r.qtyDus > 0 ? "in" : "out",
      qtyDus: Math.abs(r.qtyDus),
      referenceId: r.orderId,
      createdAt: jakartaIso(r.createdAt),
      source: r.type,
      productName: r.productName,
      customerName: r.customerName,
      note: r.note,
      createdBy: ref(r.createdBy),
    })),
    page: page.page,
    limit: page.limit,
    total: num(total),
  };
}
