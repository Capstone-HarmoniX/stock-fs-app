import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { deleteProduct, getProduct, updateProduct } from "@/lib/server/services/catalog";
import { Fields, pathId } from "@/lib/server/validate";

type P = { productId: string };

/** P1 [v1.3] */
export const GET = authed<P>(async ({ params }) => ok(await getProduct(pathId(params.productId, "Produk"))));

/** P2 [v1.3] / P3 [v1.4] Only the fields sent are changed. Stock is changed via /stock/*. */
export const PATCH = authed<P>(async ({ req, ctx, params }) => {
  const id = pathId(params.productId, "Produk");
  const f = Fields.body(await readJson(req));
  const patch = {
    name: f.has("name") ? f.str("name", { required: true, max: 100 }) : undefined,
    category: f.has("category") ? f.str("category", { required: true, max: 50 }) : undefined,
    pricePerDusRp: f.has("pricePerDusRp") ? f.int("pricePerDusRp", { required: true, min: 1 }) : undefined,
    minStockDus: f.has("minStockDus") ? f.int("minStockDus", { required: true, min: 0 }) : undefined,
    archived: f.has("archived") ? f.bool("archived", { required: true }) : undefined,
  };
  return ok(await updateProduct(ctx, id, patch), "Produk berhasil diperbarui.");
});

/** P5 [v1.4] Only a product that was never in an order (25 otherwise). */
export const DELETE = authed<P>(async ({ ctx, params }) =>
  ok(await deleteProduct(ctx, pathId(params.productId, "Produk")), "Produk berhasil dihapus."),
);
