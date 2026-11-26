import { ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { getOrder } from "@/lib/server/services/orders";
import { pathId } from "@/lib/server/validate";

/** O1 [v1.3] */
export const GET = authed<{ orderId: string }>(async ({ params }) => ok(await getOrder(pathId(params.orderId, "Pesanan"))));
