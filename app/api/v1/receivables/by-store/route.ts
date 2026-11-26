import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { receivablesByStore } from "@/lib/server/services/payments";
import { Fields } from "@/lib/server/validate";

/** B3 [v1.3] Bon screen: one row per store. */
export const GET = authed(async ({ req, ctx }) => {
  const q = Fields.query(req);
  return ok(await receivablesByStore(ctx, { search: q.str("search", { max: 100 }) }, q.page()));
});
