# Backend — setup & architecture

Implements [`API_CONTRACT.md`](./API_CONTRACT.md) (team contract v1.2 + v1.3 to v1.6 additions) on the schema in [`DB_SCHEMA.md`](./DB_SCHEMA.md).
Stack: Next.js route handlers · Drizzle ORM · Postgres on Supabase · own auth (HS256 Bearer JWT, scrypt passwords) · Cloudflare R2 for imports.

## 1. First-time setup (Supabase)

1. Create a Supabase project. It only hosts Postgres; Supabase Auth is not used.
2. `cp .env.example .env.local` and fill it in (connection strings: Settings → Database):
   - `DATABASE_URL`: **transaction pooler** (port 6543), used by the app.
   - `DATABASE_URL_DIRECT`: **session pooler or direct** (port 5432), used for migrations.
   - `AUTH_JWT_SECRET`: signs the access and refresh tokens, min 32 characters (`openssl rand -base64 48`).
3. Apply the schema: `npm run db:migrate`
4. Create the owner login and demo data: set `SEED_OWNER_PASSWORD`, then `npm run db:seed` (dev / staging only; it **wipes** business data).
5. `npm run dev`, then log in with `POST /api/v1/auth/login` `{ "username": "owner", "password": "…" }`.

Extra users: `npm run user:create -- <username> <password> [name] [owner|staff]`. The role defaults to `owner`. If the username exists, only its password is reset.

## 2. Local development without Supabase

```bash
docker run -d --name byn-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=byn -p 54329:5432 postgres:17-alpine
docker exec -i byn-pg psql -U postgres -d byn < scripts/local-supabase-stub.sql   # anon / authenticated roles
DATABASE_URL=postgres://postgres:postgres@localhost:54329/byn npm run db:migrate
DATABASE_URL=postgres://postgres:postgres@localhost:54329/byn npm run db:seed
```

Also set `AUTH_JWT_SECRET` in `.env.local`. The README has the same steps for PowerShell.

## 3. API docs (`/docs`)

Interactive reference (Scalar) generated from `lib/server/openapi.ts`, with a "try it" client for every endpoint.

- Set `DOCS_USERNAME` and `DOCS_PASSWORD`, then open `/docs`; the browser asks for them (HTTP Basic). With either unset, `/docs` returns 404.
- Raw spec for Postman / codegen: `/docs/openapi.json` (same login).
- To call protected endpoints from the page: run **Auth → Login**, copy `data.token`, and paste it into the Bearer auth field.
- The page loads Scalar's script from jsDelivr; the spec itself is served by the app and embedded in the page.
- `tests/api/openapi.test.mts` fails if a route handler and the spec disagree, so update `openapi.ts` together with any endpoint change.

Basic auth sends the password with every request, so only use `/docs` over HTTPS outside localhost, and use a password that's different from any real account.

## 4. Commands

| Command | What it does |
|---|---|
| `npm run db:generate` | New migration from changes to `lib/db/schema.ts` |
| `npm run db:migrate` | Apply migrations in `drizzle/` |
| `npm run db:seed` | Wipe + load 6 weeks of demo data (refuses in production) |
| `npm run db:studio` | Drizzle Studio |
| `npm run test:api` | API tests: real handlers + Postgres in a separate `byn_test` DB, which is dropped and recreated (needs the local container; override with `TEST_DATABASE_URL`). Also checks that the docs spec is valid and in sync with the routes |
| `npm run user:create` | Create a user or reset a password |

## 5. Layout

```
app/api/v1/**/route.ts     thin handlers: parse + validate → service → envelope
lib/server/http.ts         response envelope, response codes (00–27, 99), JSON body reader
lib/server/validate.ts     field readers that raise 11 / 12 / 13 with the field name
lib/server/route.ts        authed() / open() wrappers, per-request Ctx { userId, now }
lib/server/auth.ts         Bearer JWT check, username login, refresh, password hashing
lib/server/services/*.ts   business rules + queries (catalog, stores, orders, payments, dashboard, import, ai, audit)
lib/server/storage.ts      R2: presigned upload links, reading uploaded files
lib/server/seed.ts         demo data through the same services
lib/server/time.ts         Asia/Jakarta dates
lib/db/schema.ts           Drizzle tables, enums, views
drizzle/0000_init.sql      generated tables
drizzle/0001_*.sql         hand-written: triggers (audit, attribution, overpay guard, new-user profile), views, RLS
drizzle/0002_*.sql         generated: archived flags, delivery reversal allowed in stock_movements_sign
drizzle/0003_*.sql         generated: stores.type (toko / agen), existing stores become toko
drizzle/0004_*.sql         own auth: profiles.password_hash, drops the Supabase auth.users wiring
drizzle/0005_*.sql         payment reversal: reversed_at / reversed_by / reverse_reason, view and guard ignore reversed entries
drizzle/0006_*.sql         imports table
```

## 6. Rules worth knowing

- **Every write runs in one transaction** that starts with `set_config('app.user_id', …)`. DB triggers use it to fill `created_by` / `updated_by` and write `audit_log`, so endpoints can't forget.
- **Stock**: a delivery locks the product rows (`FOR UPDATE`, in id order) and checks *all* items before writing. Two parallel deliveries can't both take the last stock; a test covers this.
- **Undo, not erase**: reverting a delivery writes positive `delivery` movements with a note instead of deleting the original rows, so the stock history shows both. Hard deletes (products, stores) are only allowed when nothing references the row; otherwise the API answers 25 and the FE offers archive.
- **Toko / agen** [v1.5]: a bon order for a `toko` is refused with 15 when it is created. Nothing else checks the type, so a store switched from agen to toko keeps its old bon payable (and a reopened old bon order stays bon).
- **Money**: `payment_entries` has a DB trigger that rejects overpaying or paying a voided (cancelled) bill, as a backstop behind the API checks.
- **RLS is on with no policies**: Supabase's auto REST API can't read or write the tables with the anon key. Only the server's DB connection can.
- **Owner only**: imports and payment reversal answer 26 for staff, checked in the service or handler.
- **AI service** (see [`AI_INTEGRATION.md`](./AI_INTEGRATION.md)): called only from the server with `X-API-Key`, with timeouts of 15 s (prediction) and 30 s (chat). Store names are sent as `TOKO-001`… and mapped back. Failures come back to the FE as code 19.
- **Logs**: every API request writes one pino line from the `authed` / `open` wrappers: method, path (no query string), status, duration in ms, user id. Level follows the status: info (2xx), warn (4xx), error (5xx, with the stack). `LOG_LEVEL=warn` shows only problems; `LOG_PRETTY=false` gives JSON in development. Bodies and tokens are never logged. The API tests default to `LOG_LEVEL=silent`.
- **Cache Components** is on in this app: handlers read the auth header first, so they always run per request. The wrappers call `unstable_rethrow` so Next's internal signals are never swallowed.

## 7. Adding an endpoint

1. Put the query / rule in a service under `lib/server/services/`; take `ctx: Ctx` and use `withUser(ctx.userId, tx => …)` for writes.
2. Add `app/api/v1/<path>/route.ts`: `export const POST = authed(async ({ req, ctx }) => { const f = Fields.body(await readJson(req)); … return ok(data, "…berhasil…") })`.
3. Throw `ApiError(CODES.X, "pesan")` for business errors; anything else becomes 99.
4. Add a case to `tests/api/api.test.mts`, describe it in `lib/server/openapi.ts` (the docs test enforces this) and in `API_CONTRACT.md`.
