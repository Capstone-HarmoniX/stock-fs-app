import { and, count, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Page } from "../http";
import { jakartaIso } from "../time";
import { num, userRefs } from "./common";

const { auditLog } = schema;

export const AUDIT_ENTITIES = ["category", "product", "store"] as const;

/* DB columns are snake_case; the API speaks camelCase. */
const FIELD_NAMES: Record<string, string> = {
  name: "name",
  category_id: "categoryId",
  price_per_dus_rp: "pricePerDusRp",
  min_stock_dus: "minStockDus",
  code: "code",
  area: "area",
  phone: "phone",
  notes: "notes",
};

export interface AuditFilter {
  entity?: (typeof AUDIT_ENTITIES)[number];
  entityId?: string;
  from?: string;
  to?: string;
}

export async function listAudit(f: AuditFilter, page: Page) {
  const db = getDb();
  const conds: SQL[] = [];
  if (f.entity) conds.push(eq(auditLog.entity, f.entity));
  if (f.entityId) conds.push(eq(auditLog.entityId, f.entityId));
  if (f.from) conds.push(gte(sql`(${auditLog.changedAt} at time zone 'Asia/Jakarta')::date`, f.from));
  if (f.to) conds.push(lte(sql`(${auditLog.changedAt} at time zone 'Asia/Jakarta')::date`, f.to));
  const where = conds.length ? and(...conds) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(auditLog).where(where).orderBy(desc(auditLog.changedAt), desc(auditLog.id)).limit(page.limit).offset(page.offset),
    db.select({ total: count() }).from(auditLog).where(where),
  ]);
  const ref = await userRefs(db, rows.map((r) => r.changedBy));
  return {
    items: rows.map((r) => ({
      auditId: r.id,
      entity: r.entity,
      entityId: r.entityId,
      action: r.action,
      changes: Object.fromEntries(Object.entries(r.changes).map(([k, v]) => [FIELD_NAMES[k] ?? k, v])),
      changedBy: ref(r.changedBy),
      changedAt: jakartaIso(r.changedAt),
    })),
    page: page.page,
    limit: page.limit,
    total: num(total),
  };
}
