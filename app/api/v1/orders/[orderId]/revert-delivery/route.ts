import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { revertDelivery } from "@/lib/server/services/orders";
import { pathId } from "@/lib/server/validate";

/** O5 [v1.4] Only orders that are `dikirim`: stock comes back, status returns to `dipesan`. */
export const POST = authed<{ orderId: string }>(async ({ ctx, params }) =>
  ok(await revertDelivery(ctx, pathId(params.orderId, "Pesanan")), "Pengiriman berhasil diurungkan."),
);
