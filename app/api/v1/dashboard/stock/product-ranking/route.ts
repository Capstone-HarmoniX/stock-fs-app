import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { productRanking, SORTS } from "@/lib/server/services/dashboard-charts";
import { Fields } from "@/lib/server/validate";

export const GET = authed(async ({ req }) => {
  const q = Fields.query(req);
  return ok(
    await productRanking({
      startDate: q.date("startDate", { required: true }),
      endDate: q.date("endDate", { required: true }),
      sort: q.oneOf("sort", SORTS) ?? "desc",
      limit: q.int("limit", { min: 1, max: 100 }) ?? 5,
    }),
  );
});
