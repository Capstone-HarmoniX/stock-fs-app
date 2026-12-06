import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { reversePayment } from "@/lib/server/services/payments";
import { Fields, pathId } from "@/lib/server/validate";

/** [v1.6] Owner only: reverse one payment entry (`paymentId`) or all of an order's payments. */
export const POST = authed<{ orderId: string }>(async ({ req, ctx, params, user }) => {
  const id = pathId(params.orderId, "Pesanan");
  const f = Fields.body(await readJson(req));
  const paymentId = f.id("paymentId", { label: "Pembayaran" });
  const reason = f.str("reason", { required: true, max: 200 });
  return ok(await reversePayment(ctx, user, id, { paymentId, reason }), "Pembayaran dibatalkan.");
});
