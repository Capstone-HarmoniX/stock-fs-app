/* npm run user:create -- <username> <password> [name] [owner|staff]
   Creates a user, or resets the password if the username exists. Safe on production data. */
import { config } from "dotenv";

config({ path: ".env.local" });
config();

async function main() {
  const [username, password, name, role] = process.argv.slice(2);
  if (!username || !password) throw new Error("Usage: npm run user:create -- <username> <password> [name] [owner|staff]");
  const { upsertUser } = await import("@/lib/server/auth");
  const id = await upsertUser({ username, password, name, role: role === "staff" ? "staff" : "owner" });
  console.log(`User "${username.toLowerCase()}" ready (${id}).`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
