import { CODES, ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { createOrder, listOrders, ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from "@/lib/server/services/orders";
import { elementFields, Fields } from "@/lib/server/validate";

/** 3.8 Daftar Pesanan */
export const GET = authed(async ({ req }) => {
  const q = Fields.query(req);
  const filter = {
    status: q.list("status", ORDER_STATUSES),
    paymentStatus: q.oneOf("paymentStatus", PAYMENT_STATUSES),
    customerName: q.str("customerName", { max: 100 }),
    from: q.date("from"),
    to: q.date("to"),
    storeId: q.id("storeId", { label: "Toko" }),
    scheduledFrom: q.date("scheduledFrom"),
    scheduledTo: q.date("scheduledTo"),
    sort: q.oneOf("sort", ["orderdate", "scheduleddeliverydate"] as const),
  };
  return ok(await listOrders({ ...filter, sort: filter.sort === "scheduleddeliverydate" ? "scheduledDeliveryDate" : "orderDate" }, q.page()));
});

/** 3.7 Catat Pesanan */
export const POST = authed(async ({ req, ctx }) => {
  const f = Fields.body(await readJson(req));
  const storeId = f.id("storeId", { label: "Toko" });
  const customerName = f.str("customerName", { required: !storeId, max: 100 });
  const orderDate = f.date("orderDate");
  const scheduledDeliveryDate = f.date("scheduledDeliveryDate");
  const paymentMethod = f.oneOf("paymentMethod", PAYMENT_METHODS, {
    required: true,
    code: CODES.BAD_PAYMENT_METHOD,
    message: "Metode pembayaran tidak valid. Gunakan cash atau bon.",
  });
  const items = f.array("items", { required: true, min: 1, max: 100 }).map((raw, i) => {
    const item = elementFields("items", raw, i);
    return {
      productId: item.id(`items[${i}].productId`, { required: true, label: "Produk" }),
      qtyDus: item.int(`items[${i}].qtyDus`, { required: true, min: 1 }),
    };
  });
  return ok(await createOrder(ctx, { storeId, customerName, orderDate, scheduledDeliveryDate, paymentMethod, items }), "Pesanan berhasil dicatat.");
});
