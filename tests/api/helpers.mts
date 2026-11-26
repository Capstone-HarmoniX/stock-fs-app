/* eslint-disable @typescript-eslint/no-explicit-any -- test harness passes loosely typed JSON around */
/* Integration test harness: real route handlers, real Postgres, signed JWTs.
   Needs a local Postgres (see docs/BACKEND.md). Uses its own database so dev data is untouched:
   TEST_DATABASE_URL (default postgres://postgres:postgres@localhost:54329/byn_test). */
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT } from "jose";
import postgres from "postgres";

const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/byn_test";
const JWT_SECRET = "test-jwt-secret-at-least-32-characters-long";

process.env.DATABASE_URL = TEST_URL;
process.env.SUPABASE_JWT_SECRET = JWT_SECRET;
process.env.DATABASE_POOL_MAX = "10";
delete process.env.AI_SERVICE_URL;

let prepared: Promise<void> | undefined;

/** Create the test DB once per process, install the Supabase stub and run migrations. */
export function prepareDatabase(): Promise<void> {
  prepared ??= (async () => {
    const url = new URL(TEST_URL);
    const dbName = url.pathname.slice(1);
    const admin = postgres({ host: url.hostname, port: Number(url.port), username: url.username, password: url.password, database: "postgres", onnotice: () => {} });
    await admin.unsafe(`drop database if exists "${dbName}" with (force)`);
    await admin.unsafe(`create database "${dbName}"`);
    await admin.end();

    const raw = postgres(TEST_URL, { onnotice: () => {} });
    await raw.unsafe(readFileSync("scripts/local-supabase-stub.sql", "utf8"));
    await raw.end();

    const { getDb } = await import("@/lib/db");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(getDb(), { migrationsFolder: "drizzle" });
  })();
  return prepared;
}

export async function createUser(username: string): Promise<string> {
  const { getDb } = await import("@/lib/db");
  const { sql } = await import("drizzle-orm");
  const db = getDb();
  await db.execute(sql`insert into auth.users (email, raw_user_meta_data) values (${`${username}@test.local`}, ${JSON.stringify({ username, name: username })}::jsonb)`);
  const [row] = await db.execute<{ id: string }>(sql`select id from public.profiles where username = ${username}`);
  return row.id;
}

export function tokenFor(userId: string, expiresIn = "1h"): Promise<string> {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(new TextEncoder().encode(JWT_SECRET));
}

type Handler = (req: Request, ctx: { params: Promise<any> }) => Promise<Response>;

export interface ApiResult<T = any> {
  status: number;
  code: string;
  message: string;
  data: T;
}

export interface CallOpts {
  token?: string | null;
  body?: unknown;
  params?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  contentType?: string;
}

export async function call<T = any>(handler: Handler, opts: CallOpts = {}): Promise<ApiResult<T>> {
  const url = new URL("http://test.local/api/v1/x");
  for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, String(v));
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let body: string | undefined;
  if (opts.body !== undefined) {
    body = typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
    headers["content-type"] = opts.contentType ?? "application/json";
  }
  const req = new Request(url, { method: body ? "POST" : "GET", headers, body });
  const res = await handler(req, { params: Promise.resolve(opts.params ?? {}) });
  const json = (await res.json()) as { responseCode: string; responseMessage: string; data: T };
  return { status: res.status, code: json.responseCode, message: json.responseMessage, data: json.data };
}

/** Tiny fake of the FastAPI AI service. `reply` decides each response. */
export async function startFakeAi(reply: (path: string, body: any) => { status: number; json: unknown }) {
  const calls: { path: string; body: any; apiKey?: string }[] = [];
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ path: req.url ?? "", body, apiKey: req.headers["x-api-key"] as string | undefined });
      const out = reply(req.url ?? "", body);
      res.writeHead(out.status, { "content-type": "application/json" });
      res.end(JSON.stringify(out.json));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, calls, close: () => new Promise<void>((r) => server.close(() => r())) };
}

export const aiOk = (data: unknown) => ({ status: 200, json: { responseMessage: "ok", responseCode: "00", data } });
