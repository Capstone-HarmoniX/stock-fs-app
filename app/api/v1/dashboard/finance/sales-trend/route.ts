import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { salesTrend, STORE_TYPES } from "@/lib/server/services/dashboard-charts";
import { Fields } from "@/lib/server/validate";

export const GET = authed(async ({ req }) => {
  const q = Fields.query(req);
  return ok(
    await salesTrend({
      startDate: q.date("startDate", { required: true }),
      endDate: q.date("endDate", { required: true }),
      storeType: q.oneOf("storeType", STORE_TYPES) ?? "semua",
    }),
  );
});
