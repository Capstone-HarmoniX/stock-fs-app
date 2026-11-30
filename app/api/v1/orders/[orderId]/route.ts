import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { getOrder, updateOrder } from "@/lib/server/services/orders";
import { elementFields, Fields, pathId } from "@/lib/server/validate";

type P = { orderId: string };

/** O1 [v1.3] */
export const GET = authed<P>(async ({ params }) => ok(await getOrder(pathId(params.orderId, "Pesanan"))));

/** O4 [v1.4] Edit a pending order. Only the fields sent are changed; send
    `scheduledDeliveryDate: null` to clear it. `items` replaces the whole list. */
export const PATCH = authed<P>(async ({ req, ctx, params }) => {
  const id = pathId(params.orderId, "Pesanan");
  const f = Fields.body(await readJson(req));
  const scheduledDeliveryDate = f.has("scheduledDeliveryDate") ? (f.date("scheduledDeliveryDate") ?? null) : undefined;
  const items = f.has("items")
    ? f.array("items", { required: true, min: 1, max: 100 }).map((raw, i) => {
        const item = elementFields("items", raw, i);
        return {
          productId: item.id(`items[${i}].productId`, { required: true, label: "Produk" }),
          qtyDus: item.int(`items[${i}].qtyDus`, { required: true, min: 1 }),
        };
      })
    : undefined;
  return ok(await updateOrder(ctx, id, { scheduledDeliveryDate, items }), "Pesanan berhasil diperbarui.");
});
