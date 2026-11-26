import { envelope, CODES, ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { runSeed } from "@/lib/server/seed";

/** D1 [v1.3] Dev / staging only: wipe and load demo data. 404 in production. */
export const POST = authed(async ({ user }) => {
  if (process.env.NODE_ENV === "production") return envelope(CODES.NOT_FOUND, "Data tidak ditemukan.", null);
  return ok(await runSeed({ ownerId: user.userId }), "Data demo berhasil dimuat.");
});
