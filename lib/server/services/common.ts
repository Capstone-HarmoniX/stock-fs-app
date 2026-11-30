import { inArray, sql, type SQL } from "drizzle-orm";
import { schema, type Executor } from "@/lib/db";
import { ApiError, CODES } from "../http";
import { jakartaDate } from "../time";
import type { Ctx } from "../route";

export const today = (ctx: Ctx) => jakartaDate(ctx.now);

/** Postgres error fields, unwrapped from Drizzle's query error. */
export function pgError(err: unknown): { code?: string; constraint?: string; hint?: string } {
  let e = err as { code?: string; constraint_name?: string; hint?: string; cause?: unknown } | undefined;
  for (let i = 0; i < 3 && e && !e.code && e.cause; i++) e = e.cause as typeof e;
  return { code: e?.code, constraint: e?.constraint_name, hint: e?.hint };
}

/** Map a unique-index violation to code 21 with a friendly message. */
export function rethrowDuplicate(err: unknown, messages: Record<string, string>): never {
  const { code, constraint } = pgError(err);
  if (code === "23505" && constraint && messages[constraint]) throw new ApiError(CODES.DUPLICATE, messages[constraint]);
  throw err;
}

/** Delete blocked by history (code 25). A foreign-key violation means a row
    referencing it appeared after the check ran, which is the same answer. */
export function hasHistory(message: string) {
  return new ApiError(CODES.HAS_HISTORY, message);
}

export function rethrowHasHistory(err: unknown, message: string): never {
  if (pgError(err).code === "23503") throw hasHistory(message);
  throw err;
}

/** `%term%` for ILIKE with the user's own % and _ escaped. */
export function likeTerm(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export const ci = (column: SQL | unknown, value: string) => sql`lower(btrim(${column})) = lower(btrim(${value}))`;

export interface UserRef {
  userId: string;
  name: string;
}

/** Look up display names for created_by / updated_by columns. */
export async function userRefs(db: Executor, ids: (string | null | undefined)[]): Promise<(id: string | null | undefined) => UserRef | null> {
  const unique = [...new Set(ids.filter((v): v is string => !!v))];
  const rows = unique.length
    ? await db.select({ id: schema.profiles.id, name: schema.profiles.name, username: schema.profiles.username }).from(schema.profiles).where(inArray(schema.profiles.id, unique))
    : [];
  const map = new Map(rows.map((r) => [r.id, { userId: r.id, name: r.name || r.username }]));
  return (id) => (id ? map.get(id) ?? null : null);
}

export const num = (v: unknown) => Number(v ?? 0);
