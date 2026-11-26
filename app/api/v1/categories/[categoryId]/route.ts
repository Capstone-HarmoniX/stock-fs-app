import { ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { renameCategory } from "@/lib/server/services/catalog";
import { Fields, pathId } from "@/lib/server/validate";

/** C3 [v1.3] Rename. */
export const PATCH = authed<{ categoryId: string }>(async ({ req, ctx, params }) => {
  const id = pathId(params.categoryId, "Kategori");
  const f = Fields.body(await readJson(req));
  return ok(await renameCategory(ctx, id, f.str("name", { required: true, max: 50 })), "Kategori berhasil diperbarui.");
});
