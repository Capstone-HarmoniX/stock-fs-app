import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { listReceivables } from "@/lib/server/services/payments";
import { Fields } from "@/lib/server/validate";

/** 3.11 Daftar Bon Belum Lunas */
export const GET = authed(async ({ req, ctx }) => {
  const q = Fields.query(req);
  return ok(await listReceivables(ctx, { storeId: q.id("storeId", { label: "Toko" }) }, q.page()));
});
