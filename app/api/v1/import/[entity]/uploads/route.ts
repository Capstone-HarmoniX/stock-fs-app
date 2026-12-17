import { ApiError, CODES, ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { isImportEntity, requireOwner, startImport } from "@/lib/server/services/import";
import { Fields } from "@/lib/server/validate";

export const POST = authed<{ entity: string }>(async ({ req, params, ctx, user }) => {
  requireOwner(user);
  if (!isImportEntity(params.entity)) throw new ApiError(CODES.NOT_FOUND, "Jenis data impor tidak ditemukan.");
  const f = Fields.body(await readJson(req));
  const fileName = f.str("fileName", { required: true, max: 255 });
  const sizeBytes = f.int("sizeBytes", { required: true, min: 0 });
  return ok(await startImport(ctx, params.entity, { fileName, sizeBytes }), "Tautan unggah berhasil dibuat.");
});
