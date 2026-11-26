import { badFormat, ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { payInFull } from "@/lib/server/services/payments";
import { Fields, pathId } from "@/lib/server/validate";

/** 3.10 Ubah Pembayaran Bon menjadi Lunas (pays the whole remaining amount). */
export const PATCH = authed<{ orderId: string }>(async ({ req, ctx, params }) => {
  const id = pathId(params.orderId, "Pesanan");
  const f = Fields.body(await readJson(req));
  const status = f.str("paymentStatus", { required: true });
  if (status.toLowerCase() !== "lunas") throw badFormat("paymentStatus");
  return ok(await payInFull(ctx, id, f.date("paidDate")), "Pembayaran berhasil diperbarui.");
});
