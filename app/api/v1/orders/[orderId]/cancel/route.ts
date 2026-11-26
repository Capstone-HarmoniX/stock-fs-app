import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { cancelOrder } from "@/lib/server/services/orders";
import { pathId } from "@/lib/server/validate";

/** O2 [v1.3] Only orders that are still `dipesan`. */
export const POST = authed<{ orderId: string }>(async ({ ctx, params }) =>
  ok(await cancelOrder(ctx, pathId(params.orderId, "Pesanan")), "Pesanan berhasil dibatalkan."),
);
