import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { orderShortages } from "@/lib/server/services/orders";
import { pathId } from "@/lib/server/validate";

/** O3 [v1.3] Pre-check before the deliver dialog; empty list = OK to deliver. */
export const GET = authed<{ orderId: string }>(async ({ params }) => ok(await orderShortages(pathId(params.orderId, "Pesanan"))));
