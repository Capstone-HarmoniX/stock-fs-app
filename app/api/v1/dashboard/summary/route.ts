import { badFormat, ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { dashboardSummary } from "@/lib/server/services/dashboard";
import { Fields } from "@/lib/server/validate";

/** 3.12 Ringkasan Dashboard */
export const GET = authed(async ({ req, ctx }) => {
  const q = Fields.query(req);
  const filter = { from: q.date("from"), to: q.date("to"), category: q.str("category", { max: 50 }) };
  if (filter.from && filter.to && filter.from > filter.to) throw badFormat("from");
  return ok(await dashboardSummary(ctx, filter));
});
