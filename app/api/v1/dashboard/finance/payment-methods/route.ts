import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { GROUP_BY, paymentMethods, STORE_TYPES } from "@/lib/server/services/dashboard-charts";
import { Fields } from "@/lib/server/validate";

export const GET = authed(async ({ req }) => {
  const q = Fields.query(req);
  return ok(
    await paymentMethods({
      startDate: q.date("startDate", { required: true }),
      endDate: q.date("endDate", { required: true }),
      storeType: q.oneOf("storeType", STORE_TYPES) ?? "semua",
      groupBy: q.oneOf("groupBy", GROUP_BY) ?? "month",
    }),
  );
});
