import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/* One pool per server process. In dev, Next reloads modules on every change,
   so the client is cached on globalThis to avoid leaking connections. */

function createClient(url: string) {
  type Options = postgres.Options<Record<string, never>> & { max_pipeline: number };
  const max = Number(process.env.DATABASE_POOL_MAX ?? 5);
  // Supabase's transaction pooler (port 6543) does not support prepared statements.
  const base = { prepare: false, idle_timeout: 20 };
  // Never queue a second query on a busy connection. When more queries run at
  // once than the pool has connections, postgres.js pipelines the extra ones,
  // and through the transaction pooler a pipelined query with no parameters
  // never gets an answer, so the request hangs (e.g. /dashboard/summary runs
  // 7 queries in parallel on a pool of 5). With 0, extra queries wait for a
  // free connection instead. postgres.js supports this option but its types
  // leave it out, hence the widened type.
  const client = postgres(url, { ...base, max, max_pipeline: 0 } as Options);
  // sql.begin only binds its connection when max_pipeline >= 1, so with 0 every
  // transaction fails. Transactions get their own pool; each holds one connection.
  const txClient = postgres(url, { ...base, max: Math.max(1, Math.ceil(max / 2)), max_pipeline: 1 } as Options);
  client.begin = txClient.begin;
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
