import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { reopenOrder } from "@/lib/server/services/orders";
import { pathId } from "@/lib/server/validate";

/** O6 [v1.4] Only orders that are `dibatalkan`: status returns to `dipesan`, no stock change. */
export const POST = authed<{ orderId: string }>(async ({ ctx, params }) =>
  ok(await reopenOrder(ctx, pathId(params.orderId, "Pesanan")), "Pesanan berhasil dibuka kembali."),
);
