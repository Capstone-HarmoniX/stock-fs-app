import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { payPart } from "@/lib/server/services/payments";
import { Fields, pathId } from "@/lib/server/validate";

/** B1 [v1.3] Partial bon payment. */
export const POST = authed<{ orderId: string }>(async ({ req, ctx, params }) => {
  const id = pathId(params.orderId, "Pesanan");
  const f = Fields.body(await readJson(req));
  const amountRp = f.int("amountRp", { required: true, min: 1 });
  return ok(await payPart(ctx, id, amountRp, f.date("paidDate")), "Pembayaran berhasil dicatat.");
});
