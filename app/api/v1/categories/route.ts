import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { createCategory, listCategories } from "@/lib/server/services/catalog";
import { Fields } from "@/lib/server/validate";

/** C1 [v1.3] */
export const GET = authed(async () => ok(await listCategories()));

/** C2 [v1.3] */
export const POST = authed(async ({ req, ctx }) => {
  const f = Fields.body(await readJson(req));
  return ok(await createCategory(ctx, f.str("name", { required: true, max: 50 })), "Kategori berhasil ditambahkan.");
});
