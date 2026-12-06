/* Throwaway Postgres for the Playwright proof: PGlite behind a TCP socket,
   migrated from ./drizzle, with one test user. Never touches a real database. */
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const PORT = Number(process.env.E2E_DB_PORT ?? 54330);

async function main() {
  const db = await PGlite.create();
  await db.exec(readFileSync("scripts/local-supabase-stub.sql", "utf8"));
  const files = readdirSync("drizzle").filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  for (const f of files) {
    for (const stmt of readFileSync(`drizzle/${f}`, "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) await db.exec(stmt);
    }
  }
  // Create the user through the app's own code path (hashing included).
  const { hashPassword } = await import("@/lib/server/auth");
  await db.query("insert into profiles (username, name, role, password_hash) values ($1,$2,'owner',$3)", [
    "owner",
    "Owner",
    hashPassword("proof-pass-123"),
  ]);
  const server = new PGLiteSocketServer({ db, port: PORT, host: "127.0.0.1", maxConnections: 10 });
  await server.start();
  console.log(`e2e db ready on ${PORT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
