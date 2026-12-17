import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { ApiError, CODES, notFound, type Page } from "../http";
import { logger } from "../logger";
import type { Ctx } from "../route";
import { addDays, jakartaIso } from "../time";
import { allProducts } from "./catalog";
import { maskStores, namedProducts } from "./chat-mentions";
import { num, today } from "./common";

/* Backend ↔ AI service (team contract §4). The browser never calls the AI
   service; errors come back to the FE as code 19 (v1.2 §1c). */

const log = logger.child({ module: "ai" });

const { dailySales, chatSessions, chatMessages, paymentBalances, orders, stores, products } = schema;

const unavailable = () => new ApiError(CODES.AI_UNAVAILABLE, "Layanan AI tidak tersedia, coba lagi nanti.", 503);
const rateLimited = () => new ApiError(CODES.AI_UNAVAILABLE, "Layanan AI sedang dibatasi, coba lagi nanti.", 429);

class AiInsufficientHistory extends Error {}

interface AiEnvelope<T> {
  responseCode: string;
  responseMessage: string;
  data: T | null;
}

async function callAi<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const base = process.env.AI_SERVICE_URL;
  if (!base) throw unavailable();
  let res: Response;
  try {
    res = await fetch(new URL(path, base.endsWith("/") ? base : `${base}/`), {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": process.env.AI_SERVICE_API_KEY ?? "" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (err) {
    log.error({ err, path }, "AI service request failed");
    throw unavailable();
  }
  let json: AiEnvelope<T>;
  try {
    json = (await res.json()) as AiEnvelope<T>;
  } catch {
    log.error({ path, status: res.status }, "AI service returned non-JSON");
    throw unavailable();
  }
  if (json.responseCode === "00" && json.data) return json.data;
  if (json.responseCode === "15" || res.status === 429) throw rateLimited();
  if (json.responseCode === "13") throw new AiInsufficientHistory(json.responseMessage);
  // 14 = LLM down, 16 = bad API key (our config), 11/12/99 = request or service bug.
  log.error(
    { path, status: res.status, responseCode: json.responseCode, responseMessage: json.responseMessage },
    "AI service returned an error",
  );
  throw unavailable();
}

/* ------------------------------------------------------------ predictions */

const MIN_HISTORY = 14;
const HISTORY_DAYS = 180;

interface AiPrediction {
  productId: string;
  predictedDemandDus: number;
  recommendedRestockDus: number;
  stockStatus: "aman" | "menipis" | "kritis";
}

/** 3.13: backend gathers history from the DB and asks the AI service. */
export async function predictStock(ctx: Ctx, horizonDays: number, category?: string) {
  const db = getDb();
  const list = await allProducts(db, category);
  const ids = list.map((p) => p.productId);
  const history = ids.length
    ? await db
        .select({ productId: dailySales.productId, date: dailySales.date, qtyDus: dailySales.soldDus })
        .from(dailySales)
        .where(and(inArray(dailySales.productId, ids), gte(dailySales.date, addDays(today(ctx), -HISTORY_DAYS))))
        .orderBy(asc(dailySales.date))
    : [];
  const byProduct = new Map<string, { date: string; qtyDus: number }[]>();
  for (const h of history) byProduct.set(h.productId, [...(byProduct.get(h.productId) ?? []), { date: h.date, qtyDus: h.qtyDus }]);

  const eligible = list.filter((p) => (byProduct.get(p.productId)?.length ?? 0) >= MIN_HISTORY);
  const insufficientHistory = list
    .filter((p) => !eligible.includes(p))
    .map((p) => ({ productId: p.productId, productName: p.name, entries: byProduct.get(p.productId)?.length ?? 0 }));

  const empty = { generatedAt: jakartaIso(ctx.now), horizonDays, modelName: null, modelVersion: null, predictions: [], insufficientHistory };
  if (!eligible.length) return empty;

  let data: { modelName: string; modelVersion: string; generatedAt: string; horizonDays: number; predictions: AiPrediction[] };
  try {
    data = await callAi("api/v1/predict/stock", {
      horizonDays,
      products: eligible.slice(0, 50).map((p) => ({
        productId: p.productId,
        productName: p.name,
        currentStockDus: Math.max(0, p.stockDus),
        minStockDus: p.minStockDus,
        salesHistory: byProduct.get(p.productId) ?? [],
      })),
    }, 15_000);
  } catch (err) {
    if (err instanceof AiInsufficientHistory) {
      return { ...empty, insufficientHistory: list.map((p) => ({ productId: p.productId, productName: p.name, entries: byProduct.get(p.productId)?.length ?? 0 })) };
    }
    throw err;
  }

  const info = new Map(list.map((p) => [p.productId, p]));
  return {
    generatedAt: data.generatedAt,
    horizonDays: data.horizonDays,
    modelName: data.modelName,
    modelVersion: data.modelVersion,
    predictions: data.predictions
      .filter((p) => info.has(p.productId))
      .map((p) => ({
        productId: p.productId,
        productName: info.get(p.productId)!.name,
        currentStockDus: info.get(p.productId)!.stockDus,
        predictedDemandDus: p.predictedDemandDus,
        recommendedRestockDus: p.recommendedRestockDus,
        stockStatus: p.stockStatus,
      })),
    insufficientHistory,
  };
}

const MAX_PRODUCTS_PER_CALL = 50;

interface WeeklyForecastInput {
  /** Last complete Sunday of the history. */
  historyWeekEnd: string;
  /** Monday the forecast starts on. */
  forecastWeekStart: string;
  horizonWeeks: 1 | 2;
  /** Dus ordered per week, oldest first. */
  products: { productId: string; weeklyDemandDus: number[] }[];
}

/** Weekly demand per product from the AI service. Null when it fails or leaves
    a product out, so the dashboard can still show the database numbers. */
export async function forecastWeekly({ products: list, ...weeks }: WeeklyForecastInput): Promise<Map<string, number> | null> {
  const batches = Array.from({ length: Math.ceil(list.length / MAX_PRODUCTS_PER_CALL) }, (_, i) =>
    list.slice(i * MAX_PRODUCTS_PER_CALL, (i + 1) * MAX_PRODUCTS_PER_CALL),
  );
  try {
    const results = await Promise.all(
      batches.map((batch) =>
        callAi<{ predictions: { productId: string; predictedDemandDus: number }[] }>(
          "api/v1/predict/stock/weekly",
          { ...weeks, products: batch },
          15_000,
        ),
      ),
    );
    const demand = new Map(results.flatMap((r) => r.predictions.map((p) => [p.productId, p.predictedDemandDus])));
    return list.every((p) => demand.has(p.productId)) ? demand : null;
  } catch (err) {
    if (err instanceof ApiError || err instanceof AiInsufficientHistory) return null;
    throw err;
  }
}

/* ------------------------------------------------------------------- chat */

const INTENTS = ["stok", "penjualan", "pembayaran", "lainnya"] as const;
const ANSWER_TYPES = ["data", "no_data", "out_of_scope"] as const;

const TOPICS = {
  receivables: /\b(bon|bayar|hutang|utang|piutang|lunas|tagih)/i,
  stock: /\b(stok|stock|habis|menipis|sisa|gudang|restock)/i,
  sales: /\b(jual|laku|laris|terjual|penjualan|omzet|omset|kirim|pesan)/i,
};

/** The AI service rejects the whole request when a context list is longer than this. */
const MAX_CONTEXT_ITEMS = 50;

type ContextProduct = Awaited<ReturnType<typeof allProducts>>[number];

/** The products the question names, or else as many as fit: active before
    archived, then the furthest below their minimum stock. */
function stockContext(list: ContextProduct[], question: string) {
  const named = namedProducts(question, list);
  const ranked = (named.length ? named : list).toSorted(
    (a, b) => Number(a.archived) - Number(b.archived) || a.stockDus - a.minStockDus - (b.stockDus - b.minStockDus),
  );
  return ranked.slice(0, MAX_CONTEXT_ITEMS).map((p) => ({
    productId: p.productId,
    productName: p.name,
    stockDus: Math.max(0, p.stockDus),
    minStockDus: p.minStockDus,
  }));
}

/** Only the data the question needs; everything when no topic matches.
    Store names in the question leave as codes; `refs` maps them back. */
async function buildContext(ctx: Ctx, rawQuestion: string) {
  const db = getDb();
  const [productList, storeList] = await Promise.all([
    allProducts(db),
    db.select({ code: stores.code, name: stores.name }).from(stores),
  ]);
  const { question, codes: askedStores } = maskStores(rawQuestion, storeList, productList);
  const refs = new Map(storeList.map((s) => [s.code, s.name]));
  const wanted = Object.fromEntries(Object.entries(TOPICS).map(([k, re]) => [k, re.test(question)])) as Record<keyof typeof TOPICS, boolean>;
  const all = !wanted.receivables && !wanted.stock && !wanted.sales;
  const context: Record<string, unknown> = {};

  if (all || wanted.stock) {
    context.stock = stockContext(productList, question);
  }
  if (all || wanted.receivables) {
    const rows = await db
      .select({
        code: stores.code,
        totalBonRp: sql<number>`sum(${paymentBalances.remainingRp})`.mapWith(Number),
        oldestBonDate: sql<string>`min(${orders.orderDate})`,
      })
      .from(paymentBalances)
      .innerJoin(stores, eq(stores.id, paymentBalances.storeId))
      .innerJoin(orders, eq(orders.id, paymentBalances.orderId))
      .where(sql`${paymentBalances.remainingRp} > 0`)
      .groupBy(stores.id)
      .orderBy(desc(sql`sum(${paymentBalances.remainingRp})`));
    const receivables = rows.map((r) => ({ customerRef: r.code, totalBonRp: r.totalBonRp, oldestBonDate: String(r.oldestBonDate) }));
    // A named store always goes along, first. Without bon it is sent as Rp0, so
    // the AI answers "no bon" instead of "no data" (the date is a required field).
    const asked = askedStores.map(
      (code) => receivables.find((r) => r.customerRef === code) ?? { customerRef: code, totalBonRp: 0, oldestBonDate: today(ctx) },
    );
    context.receivables = [...asked, ...receivables.filter((r) => !askedStores.includes(r.customerRef))].slice(0, MAX_CONTEXT_ITEMS);
  }
  if (all || wanted.sales) {
    const periodEnd = today(ctx);
    const periodStart = addDays(periodEnd, -29);
    const rows = await db
      .select({ productName: products.name, soldDus: sql<number>`sum(${dailySales.soldDus})`.mapWith(Number) })
      .from(dailySales)
      .innerJoin(products, eq(products.id, dailySales.productId))
      .where(and(gte(dailySales.date, periodStart), sql`${dailySales.date} <= ${periodEnd}`))
      .groupBy(products.id)
      .orderBy(desc(sql`sum(${dailySales.soldDus})`));
    context.salesSummary = {
      periodStart,
      periodEnd,
      totalDus: rows.reduce((s, r) => s + r.soldDus, 0),
      topProducts: rows.slice(0, 5),
    };
  }
  return { question, context, refs };
}

async function ownSession(userId: string, sessionId: string) {
  const [s] = await getDb()
    .select({ id: chatSessions.id })
    .from(chatSessions)
    .where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)));
  if (!s) throw notFound("Sesi chat");
}

/** 3.14 */
export async function askAssistant(ctx: Ctx, userId: string, question: string, sessionId?: string) {
  const db = getDb();
  if (sessionId) await ownSession(userId, sessionId);
  const { question: aiQuestion, context, refs } = await buildContext(ctx, question);

  const id = sessionId ?? crypto.randomUUID();
  const data = await callAi<{ answer: string; intent: string; answerType: string }>(
    "api/v1/chat",
    { sessionId: id, question: aiQuestion, context },
    30_000,
  );

  // Swap TOKO-001 style refs back to real store names before showing or storing.
  const answer = String(data.answer ?? "").replace(/TOKO-\d{3,}/g, (code) => refs.get(code) ?? code);
  const intent = (INTENTS as readonly string[]).includes(data.intent) ? (data.intent as (typeof INTENTS)[number]) : "lainnya";
  const answerType = (ANSWER_TYPES as readonly string[]).includes(data.answerType) ? (data.answerType as (typeof ANSWER_TYPES)[number]) : "data";

  const createdAt = await db.transaction(async (tx) => {
    if (!sessionId) await tx.insert(chatSessions).values({ id, userId, createdAt: ctx.now });
    const [m] = await tx
      .insert(chatMessages)
      .values({ sessionId: id, question, answer, intent, answerType, createdAt: ctx.now })
      .returning({ createdAt: chatMessages.createdAt });
    return m.createdAt;
  });

  return { sessionId: id, answer, intent, answerType, createdAt: jakartaIso(createdAt) };
}

/** 3.15 */
export async function chatHistory(userId: string, sessionId: string | undefined, page: Page) {
  const db = getDb();
  if (sessionId) await ownSession(userId, sessionId);
  const where = and(eq(chatSessions.userId, userId), sessionId ? eq(chatMessages.sessionId, sessionId) : undefined);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        sessionId: chatMessages.sessionId,
        question: chatMessages.question,
        answer: chatMessages.answer,
        answerType: chatMessages.answerType,
        intent: chatMessages.intent,
        createdAt: chatMessages.createdAt,
      })
      .from(chatMessages)
      .innerJoin(chatSessions, eq(chatSessions.id, chatMessages.sessionId))
      .where(where)
      .orderBy(asc(chatMessages.createdAt))
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: count() }).from(chatMessages).innerJoin(chatSessions, eq(chatSessions.id, chatMessages.sessionId)).where(where),
  ]);
  return {
    items: rows.map((r) => ({ ...r, createdAt: jakartaIso(r.createdAt) })),
    page: page.page,
    limit: page.limit,
    total: num(total),
  };
}

/** The signed-in user's conversations, most recently active first, each titled by its first question. */
export async function chatSessionList(userId: string, page: Page) {
  const db = getDb();
  const lastMessageAt = sql<Date>`max(${chatMessages.createdAt})`.mapWith(chatMessages.createdAt);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        sessionId: chatSessions.id,
        title: sql<string>`(array_agg(${chatMessages.question} order by ${chatMessages.createdAt}))[1]`,
        messageCount: count(chatMessages.id),
        createdAt: chatSessions.createdAt,
        lastMessageAt,
      })
      .from(chatSessions)
      .innerJoin(chatMessages, eq(chatMessages.sessionId, chatSessions.id))
      .where(eq(chatSessions.userId, userId))
      .groupBy(chatSessions.id)
      .orderBy(desc(lastMessageAt), desc(chatSessions.createdAt))
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: count() }).from(chatSessions).where(eq(chatSessions.userId, userId)),
  ]);
  return {
    items: rows.map((r) => ({ ...r, createdAt: jakartaIso(r.createdAt), lastMessageAt: jakartaIso(r.lastMessageAt) })),
    page: page.page,
    limit: page.limit,
    total: num(total),
  };
}
