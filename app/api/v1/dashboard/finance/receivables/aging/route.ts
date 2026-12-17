import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { AGE_BUCKETS, receivablesAging } from "@/lib/server/services/dashboard-charts";
import { Fields } from "@/lib/server/validate";

export const GET = authed(async ({ req, ctx }) => {
  const q = Fields.query(req);
  return ok(
    await receivablesAging(ctx, {
      startDate: q.date("startDate"),
      endDate: q.date("endDate"),
      bucketFilter: q.oneOf("bucketFilter", AGE_BUCKETS),
    }),
  );
});
