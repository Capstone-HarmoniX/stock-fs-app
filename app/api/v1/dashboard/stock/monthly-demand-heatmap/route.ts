import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { monthlyDemand } from "@/lib/server/services/dashboard-charts";
import { Fields } from "@/lib/server/validate";

export const GET = authed(async ({ req }) => {
  const q = Fields.query(req);
  return ok(
    await monthlyDemand({
      year: q.int("year", { required: true, min: 2000, max: 2100 }),
      month: q.int("month", { min: 1, max: 12 }),
      productId: q.id("productId", { label: "Produk" }),
    }),
  );
});
