/* npm run db:seed — wipe and refill business data for dev / staging.
   Creates the owner login (hashed password) if it does not exist yet. */
import { config } from "dotenv";

config({ path: ".env.local" });
config();

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed with NODE_ENV=production.");
  const { sql } = await import("drizzle-orm");
  const { getDb } = await import("@/lib/db");
  const { runSeed } = await import("@/lib/server/seed");
  const { upsertUser } = await import("@/lib/server/auth");

  const db = getDb();
  const username = (process.env.SEED_OWNER_USERNAME ?? "owner").toLowerCase();

  // Creates the owner (or resets its password when SEED_OWNER_PASSWORD is set).
  const password = process.env.SEED_OWNER_PASSWORD;
  const existing = (await db.execute<{ id: string }>(sql`select id from public.profiles where lower(username) = ${username} limit 1`))[0]?.id;
  if (!existing && (!password || password.length < 8)) throw new Error("Set SEED_OWNER_PASSWORD (min 8 chars) to create the owner login.");
  const ownerId = password ? await upsertUser({ username, password, name: "Owner", role: "owner" }) : existing!;
  console.log(`Owner "${username}" ready`);

  const started = Date.now();
  const result = await runSeed({ ownerId });
  console.log(`Seeded ${result.products} products, ${result.stores} stores, ${result.orders} orders in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
