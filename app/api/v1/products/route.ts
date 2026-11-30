import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { createProduct, listProducts } from "@/lib/server/services/catalog";
import { Fields } from "@/lib/server/validate";

/** 3.2 Daftar Produk */
export const GET = authed(async ({ req }) => {
  const q = Fields.query(req);
  const filter = {
    category: q.str("category", { max: 50 }),
    categoryId: q.id("categoryId", { label: "Kategori" }),
    search: q.str("search", { max: 100 }),
    lowStock: q.bool("lowStock"),
    archived: q.bool("archived"),
  };
  return ok(await listProducts(filter, q.page()));
});

/** 3.3 Tambah Produk */
export const POST = authed(async ({ req, ctx }) => {
  const f = Fields.body(await readJson(req));
  const input = {
    name: f.str("name", { required: true, max: 100 }),
    category: f.str("category", { required: true, max: 50 }),
    pricePerDusRp: f.int("pricePerDusRp", { required: true, min: 1 }),
    minStockDus: f.int("minStockDus", { min: 0 }),
  };
  const initialStockDus = f.int("initialStockDus", { required: true, min: 0 });
  return ok(await createProduct(ctx, input, initialStockDus), "Produk berhasil ditambahkan.");
});
