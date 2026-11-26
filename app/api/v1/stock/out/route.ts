import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { stockOut } from "@/lib/server/services/catalog";
import { Fields } from "@/lib/server/validate";

/** 3.5 Catat Barang Keluar */
export const POST = authed(async ({ req, ctx }) => {
  const f = Fields.body(await readJson(req));
  const productId = f.id("productId", { required: true, label: "Produk" });
  const qtyDus = f.int("qtyDus", { required: true, min: 1 });
  const note = f.str("note", { max: 200 });
  return ok(await stockOut(ctx, productId, qtyDus, note), "Barang keluar berhasil dicatat.");
});
