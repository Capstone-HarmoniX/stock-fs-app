import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { payStore } from "@/lib/server/services/payments";
import { Fields, pathId } from "@/lib/server/validate";

/** B2 [v1.3] Pay a store's bons, oldest first. */
export const POST = authed<{ storeId: string }>(async ({ req, ctx, params }) => {
  const id = pathId(params.storeId, "Toko");
  const f = Fields.body(await readJson(req));
  const amountRp = f.int("amountRp", { required: true, min: 1 });
  return ok(await payStore(ctx, id, amountRp, f.date("paidDate")), "Pembayaran berhasil dicatat.");
});
