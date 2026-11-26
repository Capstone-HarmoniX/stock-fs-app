import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/* One pool per server process. In dev, Next reloads modules on every change,
   so the client is cached on globalThis to avoid leaking connections. */

function createClient(url: string) {
  const client = postgres(url, {
    // Supabase's transaction pooler (port 6543) does not support prepared statements.
    prepare: false,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    idle_timeout: 20,
  });
  return drizzle(client, { schema });
}

export type DB = ReturnType<typeof createClient>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Executor = DB | Tx;

const globalForDb = globalThis as unknown as { __bynDb?: DB };

export function getDb(): DB {
  if (globalForDb.__bynDb) return globalForDb.__bynDb;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = createClient(url);
  globalForDb.__bynDb = db;
  return db;
}

/** Run `fn` in a transaction with `app.user_id` set for the audit triggers. */
export function withUser<T>(userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId ?? ""}, true)`);
    return fn(tx);
  });
}

export { schema };
