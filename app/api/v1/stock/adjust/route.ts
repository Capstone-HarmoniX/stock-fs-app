import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { adjustStock } from "@/lib/server/services/catalog";
import { Fields } from "@/lib/server/validate";

/** S1 [v1.3] Friday recount: send the counted total, the server records the difference. */
export const POST = authed(async ({ req, ctx }) => {
  const f = Fields.body(await readJson(req));
  const productId = f.id("productId", { required: true, label: "Produk" });
  const countedDus = f.int("countedDus", { required: true, min: 0 });
  const note = f.str("note", { max: 200 });
  return ok(await adjustStock(ctx, productId, countedDus, note), "Stok berhasil disesuaikan.");
});
