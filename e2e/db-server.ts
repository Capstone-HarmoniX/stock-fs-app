/* Throwaway Postgres for the Playwright proof: embedded-postgres in a temp dir,
   migrated from ./drizzle, with one test user. Never touches a real database.
   Real Postgres, not PGlite: PGlite is one session, and the app's two pools
   interleave statements on it ("portal does not exist"). */
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import postgres from "postgres";

const PORT = Number(process.env.E2E_DB_PORT ?? 54330);

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: mkdtempSync(join(tmpdir(), "byn-e2e-pg-")),
    user: "postgres",
    password: "postgres",
    port: PORT,
    persistent: false,
    onLog: () => {},
    onError: console.error,
  });
  const stop = async () => { await pg.stop(); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  await pg.initialise();
  await pg.start();

  const sql = postgres({ host: "127.0.0.1", port: PORT, username: "postgres", password: "postgres", database: "postgres", onnotice: () => {} });
  await sql.unsafe(readFileSync("scripts/local-supabase-stub.sql", "utf8"));
  const files = readdirSync("drizzle").filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  for (const f of files) {
    for (const stmt of readFileSync(`drizzle/${f}`, "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) await sql.unsafe(stmt);
    }
  }
  // Create the user through the app's own code path (hashing included).
  const { hashPassword } = await import("@/lib/server/auth");
  await sql`insert into profiles (username, name, role, password_hash) values ('owner', 'Owner', 'owner', ${hashPassword("proof-pass-123")})`;
  await sql.end();
  console.log(`e2e db ready on ${PORT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
