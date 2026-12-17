import { ApiError, CODES, ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { isImportEntity, previewImport, requireOwner } from "@/lib/server/services/import";
import { Fields } from "@/lib/server/validate";

export const POST = authed<{ entity: string }>(async ({ req, params, ctx, user }) => {
  requireOwner(user);
  if (!isImportEntity(params.entity)) throw new ApiError(CODES.NOT_FOUND, "Jenis data impor tidak ditemukan.");
  const f = Fields.body(await readJson(req));
  const importId = f.id("importId", { required: true, label: "Unggahan" });
  return ok(await previewImport(ctx, params.entity, importId), "Pratinjau data berhasil diproses.");
});
