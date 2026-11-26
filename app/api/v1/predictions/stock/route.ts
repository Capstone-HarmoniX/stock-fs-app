import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { predictStock } from "@/lib/server/services/ai";
import { Fields } from "@/lib/server/validate";

/** 3.13 Prediksi Kebutuhan Stok (via AI service 4.2). */
export const GET = authed(async ({ req, ctx }) => {
  const q = Fields.query(req);
  const horizonDays = q.int("horizonDays", { min: 1, max: 30 }) ?? 7;
  return ok(await predictStock(ctx, horizonDays, q.str("category", { max: 50 })), "Prediksi berhasil dibuat.");
});
