import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { availableVsPrediction, PREDICTION_SORTS } from "@/lib/server/services/dashboard-charts";
import { Fields } from "@/lib/server/validate";

export const GET = authed(async ({ req, ctx }) => {
  const q = Fields.query(req);
  return ok(
    await availableVsPrediction(ctx, {
      horizonWeeks: q.int("horizonWeeks", { min: 1, max: 2 }) === 2 ? 2 : 1,
      sortBy: q.oneOf("sortBy", PREDICTION_SORTS) ?? "restock_priority",
      limit: q.int("limit", { min: 1, max: 100 }) ?? 5,
      productId: q.id("productId", { label: "Produk" }),
    }),
  );
});
