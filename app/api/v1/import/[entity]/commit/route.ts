import { ApiError, CODES, ok, readJson } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { commitImport, isImportEntity } from "@/lib/server/services/import";

export const POST = authed<{ entity: string }>(async ({ req, params, ctx }) => {
  if (!isImportEntity(params.entity)) {
    throw new ApiError(CODES.NOT_FOUND, "Jenis data impor tidak ditemukan.");
  }
  const body = await readJson(req);
  if (!Array.isArray(body.rows)) {
    throw new ApiError(CODES.EMPTY, "Field rows harus berupa daftar data.");
  }
  const result = await commitImport(ctx, params.entity, body.rows);
  return ok(result, result.message);
});
