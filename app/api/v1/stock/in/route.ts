import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { stockIn } from "@/lib/server/services/catalog";
import { Fields } from "@/lib/server/validate";

/** 3.4 Catat Barang Masuk */
export const POST = authed(async ({ req, ctx }) => {
  const f = Fields.body(await readJson(req));
  const productId = f.id("productId", { required: true, label: "Produk" });
  const qtyDus = f.int("qtyDus", { required: true, min: 1 });
  const note = f.str("note", { max: 200 });
  return ok(await stockIn(ctx, productId, qtyDus, note), "Barang masuk berhasil dicatat.");
});
