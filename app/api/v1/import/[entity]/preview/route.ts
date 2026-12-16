import { ApiError, CODES, ok } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { isImportEntity, previewImport } from "@/lib/server/services/import";

export const POST = authed<{ entity: string }>(async ({ req, params, ctx }) => {
  if (!isImportEntity(params.entity)) {
    throw new ApiError(CODES.NOT_FOUND, "Jenis data impor tidak ditemukan.");
  }
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    throw new ApiError(CODES.FORMAT, "Content-Type harus multipart/form-data dengan field 'file'.", 415);
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(CODES.FORMAT, "Form upload tidak valid.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    throw new ApiError(CODES.EMPTY, "File unggahan tidak ditemukan.");
  }

  const result = await previewImport(ctx, params.entity, file);
  return ok(result, "Pratinjau dan pembersihan data berhasil diproses.");
});
