/* npm run db:seed — wipe and refill business data for dev / staging.
   Creates the owner login if it does not exist yet:
   - with SUPABASE_SERVICE_ROLE_KEY: a real Supabase Auth user
   - without it (local Postgres + scripts/local-supabase-stub.sql): a stub auth.users row */
import { config } from "dotenv";

config({ path: ".env.local" });
config();

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed with NODE_ENV=production.");
  const { sql } = await import("drizzle-orm");
  const { getDb } = await import("@/lib/db");
  const { runSeed } = await import("@/lib/server/seed");
  const { supabaseAdmin } = await import("@/lib/server/auth");

  const db = getDb();
  const username = (process.env.SEED_OWNER_USERNAME ?? "owner").toLowerCase();
  const email = process.env.SEED_OWNER_EMAIL ?? `${username}@byn.local`;

  const find = async () =>
    (await db.execute<{ id: string }>(sql`select id from public.profiles where lower(username) = ${username} limit 1`))[0]?.id;

  let ownerId = await find();
  if (!ownerId) {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const password = process.env.SEED_OWNER_PASSWORD;
      if (!password || password.length < 8) throw new Error("Set SEED_OWNER_PASSWORD (min 8 chars) to create the owner login.");
      const { error } = await supabaseAdmin().auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { username, name: "Owner" },
      });
      if (error) throw error;
    } else {
      await db.execute(sql`insert into auth.users (email, raw_user_meta_data) values (${email}, ${JSON.stringify({ username, name: "Owner" })}::jsonb)`);
    }
    ownerId = await find();
    if (!ownerId) throw new Error("Owner profile was not created (is the on_auth_user_created trigger installed?).");
    console.log(`Created owner "${username}" <${email}>`);
  }

  const started = Date.now();
  const result = await runSeed({ ownerId });
  console.log(`Seeded ${result.products} products, ${result.stores} stores, ${result.orders} orders in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
