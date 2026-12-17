import { ApiError, CODES, ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { commitImport, isImportEntity, requireOwner } from "@/lib/server/services/import";
import { Fields } from "@/lib/server/validate";

export const POST = authed<{ entity: string }>(async ({ req, params, ctx, user }) => {
  requireOwner(user);
  if (!isImportEntity(params.entity)) throw new ApiError(CODES.NOT_FOUND, "Jenis data impor tidak ditemukan.");
  const f = Fields.body(await readJson(req));
  const importId = f.id("importId", { required: true, label: "Unggahan" });
  const result = await commitImport(ctx, params.entity, importId);
  return ok(result, result.message);
});
