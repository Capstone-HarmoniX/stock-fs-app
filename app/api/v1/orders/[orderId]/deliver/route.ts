import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { deliverOrder } from "@/lib/server/services/orders";
import { Fields, pathId } from "@/lib/server/validate";

/** 3.9 Catat Pengiriman. All items must be in stock or nothing changes (code 14). */
export const POST = authed<{ orderId: string }>(async ({ req, ctx, params }) => {
  const id = pathId(params.orderId, "Pesanan");
  const f = Fields.body(await readJson(req));
  return ok(await deliverOrder(ctx, id, f.date("deliveryDate")), "Pengiriman berhasil dicatat.");
});
