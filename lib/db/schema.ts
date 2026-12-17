import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* Design: docs/DB_SCHEMA.md (v3). Triggers, views and RLS live in the custom
   migration drizzle/0001_*.sql because drizzle-kit does not generate them. */

/* ------------------------------------------------------------------ enums */

export const userRole = pgEnum("user_role", ["owner", "staff"]);
export const movementType = pgEnum("movement_type", ["initial", "in", "out", "delivery", "adjust"]);
export const orderStatus = pgEnum("order_status", ["dipesan", "dikirim", "dibatalkan"]);
export const paymentMethod = pgEnum("payment_method", ["cash", "bon"]);
/** [v1.5] toko pays lunas only; agen may also take bon (tempo). */
export const storeType = pgEnum("store_type", ["toko", "agen"]);
export const auditEntity = pgEnum("audit_entity", ["category", "product", "store"]);
export const auditAction = pgEnum("audit_action", ["create", "update"]);
export const chatIntent = pgEnum("chat_intent", ["stok", "penjualan", "pembayaran", "lainnya"]);
export const chatAnswerType = pgEnum("chat_answer_type", ["data", "no_data", "out_of_scope"]);

export const importEntity = pgEnum("import_entity", ["products", "stores", "orders"]);
export const importStatus = pgEnum("import_status", ["uploaded", "previewed", "committed"]);

export const storeCodeSeq = pgSequence("store_code_seq");

/* ---------------------------------------------------------------- helpers */

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow();
const userRef = (name: string) => uuid(name).references(() => profiles.id, { onDelete: "set null" });
const money = (name: string) => bigint(name, { mode: "number" });
const day = (name: string) => date(name, { mode: "string" });
const jakartaToday = sql`(now() at time zone 'Asia/Jakarta')::date`;

/* ----------------------------------------------------------------- tables */

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    username: text("username").notNull(),
    name: text("name").notNull().default(""),
    /** scrypt hash ("scrypt$<salt>$<hash>"); null = account cannot log in. */
    passwordHash: text("password_hash"),
    role: userRole("role").notNull().default("owner"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("profiles_username_key").on(sql`lower(${t.username})`),
    check("profiles_username_format", sql`${t.username} ~ '^[a-z0-9._]{3,50}$'`),
  ],
);

export const categories = pgTable(
  "categories",
  {
    id: id(),
    name: text("name").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    createdBy: userRef("created_by"),
    updatedBy: userRef("updated_by"),
  },
  (t) => [
    uniqueIndex("categories_name_key").on(sql`lower(btrim(${t.name}))`),
    check("categories_name_not_blank", sql`btrim(${t.name}) <> ''`),
  ],
);

export const products = pgTable(
  "products",
  {
    id: id(),
    name: text("name").notNull(),
    categoryId: uuid("category_id").notNull().references(() => categories.id, { onDelete: "restrict" }),
    pricePerDusRp: integer("price_per_dus_rp").notNull(),
    minStockDus: integer("min_stock_dus").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    createdBy: userRef("created_by"),
    updatedBy: userRef("updated_by"),
  },
  (t) => [
    uniqueIndex("products_name_key").on(sql`lower(btrim(${t.name}))`),
    index("products_category_idx").on(t.categoryId),
    check("products_name_not_blank", sql`btrim(${t.name}) <> ''`),
    check("products_price_positive", sql`${t.pricePerDusRp} > 0`),
    check("products_min_stock_non_negative", sql`${t.minStockDus} >= 0`),
  ],
);

export const stores = pgTable(
  "stores",
  {
    id: id(),
    code: text("code").notNull().default(sql`'TOKO-' || to_char(nextval('store_code_seq'), 'FM999999999000')`),
    name: text("name").notNull(),
    area: text("area").notNull().default(""),
    phone: text("phone"),
    notes: text("notes"),
    type: storeType("type").notNull().default("toko"),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    createdBy: userRef("created_by"),
    updatedBy: userRef("updated_by"),
  },
  (t) => [
    uniqueIndex("stores_code_key").on(t.code),
    uniqueIndex("stores_name_key").on(sql`lower(btrim(${t.name}))`),
    check("stores_name_not_blank", sql`btrim(${t.name}) <> ''`),
    check("stores_phone_digits", sql`${t.phone} ~ '^[0-9]{8,15}$'`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: id(),
    storeId: uuid("store_id").notNull().references(() => stores.id, { onDelete: "restrict" }),
    orderDate: day("order_date").notNull().default(jakartaToday),
    scheduledDeliveryDate: day("scheduled_delivery_date"),
    status: orderStatus("status").notNull().default("dipesan"),
    deliveredDate: day("delivered_date"),
    deliveredAt: ts("delivered_at"),
    cancelledAt: ts("cancelled_at"),
    createdBy: userRef("created_by"),
    deliveredBy: userRef("delivered_by"),
    cancelledBy: userRef("cancelled_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_status_scheduled_idx").on(t.status, t.scheduledDeliveryDate),
    index("orders_store_idx").on(t.storeId, t.orderDate.desc()),
    index("orders_order_date_idx").on(t.orderDate),
    index("orders_delivered_date_idx").on(t.deliveredDate).where(sql`${t.status} = 'dikirim'`),
    check("orders_scheduled_after_order", sql`${t.scheduledDeliveryDate} >= ${t.orderDate}`),
    check(
      "orders_delivered_consistent",
      sql`(${t.status} = 'dikirim') = (${t.deliveredAt} IS NOT NULL AND ${t.deliveredDate} IS NOT NULL)`,
    ),
    check("orders_cancelled_consistent", sql`(${t.status} = 'dibatalkan') = (${t.cancelledAt} IS NOT NULL)`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "restrict" }),
    qtyDus: integer("qty_dus").notNull(),
    pricePerDusRp: integer("price_per_dus_rp").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.productId] }),
    index("order_items_product_idx").on(t.productId),
    check("order_items_qty_positive", sql`${t.qtyDus} > 0`),
    check("order_items_price_positive", sql`${t.pricePerDusRp} > 0`),
  ],
);

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "restrict" }),
    type: movementType("type").notNull(),
    qtyDus: integer("qty_dus").notNull(),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "restrict" }),
    note: text("note"),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
  },
  (t) => [
    index("stock_movements_product_idx").on(t.productId, t.createdAt.desc()),
    index("stock_movements_order_idx").on(t.orderId),
    index("stock_movements_type_idx").on(t.type, t.createdAt),
    check(
      "stock_movements_sign",
      sql`CASE ${t.type}
        WHEN 'initial' THEN ${t.qtyDus} > 0
        WHEN 'in' THEN ${t.qtyDus} > 0
        WHEN 'out' THEN ${t.qtyDus} < 0
        WHEN 'delivery' THEN ${t.qtyDus} < 0 OR (${t.qtyDus} > 0 AND ${t.note} IS NOT NULL)
        ELSE ${t.qtyDus} <> 0 END`,
    ),
    check("stock_movements_delivery_has_order", sql`(${t.type} = 'delivery') = (${t.orderId} IS NOT NULL)`),
    check("stock_movements_note_length", sql`length(${t.note}) <= 200`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: id(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "restrict" }),
    storeId: uuid("store_id").notNull().references(() => stores.id, { onDelete: "restrict" }),
    method: paymentMethod("method").notNull(),
    amountRp: money("amount_rp").notNull(),
    voidedAt: ts("voided_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("payments_order_key").on(t.orderId),
    index("payments_store_open_idx").on(t.storeId, t.createdAt).where(sql`${t.voidedAt} IS NULL`),
    check("payments_amount_positive", sql`${t.amountRp} > 0`),
  ],
);

export const paymentEntries = pgTable(
  "payment_entries",
  {
    id: id(),
    paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "cascade" }),
    amountRp: money("amount_rp").notNull(),
    paidDate: day("paid_date").notNull().default(jakartaToday),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
    /** Set when the owner reverses the entry; reversed entries no longer count as paid. */
    reversedAt: ts("reversed_at"),
    reversedBy: userRef("reversed_by"),
    reverseReason: text("reverse_reason"),
  },
  (t) => [index("payment_entries_payment_idx").on(t.paymentId), check("payment_entries_amount_positive", sql`${t.amountRp} > 0`)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    entity: auditEntity("entity").notNull(),
    entityId: uuid("entity_id").notNull(),
    action: auditAction("action").notNull(),
    changes: jsonb("changes").notNull().$type<Record<string, { from: unknown; to: unknown }>>(),
    changedBy: userRef("changed_by"),
    changedAt: ts("changed_at").notNull().defaultNow(),
  },
  (t) => [index("audit_log_entity_idx").on(t.entity, t.entityId, t.changedAt.desc())],
);

export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("chat_sessions_user_idx").on(t.userId, t.createdAt.desc())],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: id(),
    sessionId: uuid("session_id").notNull().references(() => chatSessions.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    intent: chatIntent("intent").notNull(),
    answerType: chatAnswerType("answer_type").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("chat_messages_session_idx").on(t.sessionId, t.createdAt),
    check("chat_messages_question_length", sql`length(${t.question}) BETWEEN 1 AND 500`),
  ],
);

/** One uploaded spreadsheet. The file lives in R2 for 90 days; this row stays. */
export const imports = pgTable(
  "imports",
  {
    id: id(),
    entity: importEntity("entity").notNull(),
    fileName: text("file_name").notNull(),
    fileHash: text("file_hash"),
    status: importStatus("status").notNull().default("uploaded"),
    result: jsonb("result").$type<{ insertedCount: number; stockAddedCount: number; totalAddedDus: number; skippedCount: number }>(),
    createdBy: userRef("created_by"),
    createdAt: createdAt(),
    committedAt: ts("committed_at"),
  },
  (t) => [
    index("imports_hash_idx").on(t.entity, t.fileHash).where(sql`${t.status} = 'committed'`),
    check("imports_file_name_length", sql`length(${t.fileName}) BETWEEN 1 AND 255`),
    check("imports_committed_consistent", sql`(${t.status} = 'committed') = (${t.committedAt} IS NOT NULL)`),
  ],
);

/* ------------------------------------------------------------------ views
   Created in the custom migration; declared here so queries are typed. */

export const productStock = pgView("product_stock", {
  productId: uuid("product_id").notNull(),
  stockDus: integer("stock_dus").notNull(),
  reservedDus: integer("reserved_dus").notNull(),
}).existing();

export const paymentBalances = pgView("payment_balances", {
  paymentId: uuid("payment_id").notNull(),
  orderId: uuid("order_id").notNull(),
  storeId: uuid("store_id").notNull(),
  method: paymentMethod("method").notNull(),
  amountRp: money("amount_rp").notNull(),
  paidRp: money("paid_rp").notNull(),
  remainingRp: money("remaining_rp").notNull(),
  createdAt: ts("created_at").notNull(),
}).existing();

export const dailySales = pgView("daily_sales", {
  productId: uuid("product_id").notNull(),
  date: day("date").notNull(),
  soldDus: integer("sold_dus").notNull(),
  salesRp: money("sales_rp").notNull(),
}).existing();
