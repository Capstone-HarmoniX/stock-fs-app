import { ApiError, CODES } from "@/lib/server/http";
import { authed } from "@/lib/server/route";
import { today } from "@/lib/server/services/common";
import { generateTemplate, isImportEntity, requireOwner } from "@/lib/server/services/import";

export const GET = authed<{ entity: string }>(async ({ req, params, ctx, user }) => {
  requireOwner(user);
  if (!isImportEntity(params.entity)) {
    throw new ApiError(CODES.NOT_FOUND, "Jenis data impor tidak ditemukan.");
  }
  const url = new URL(req.url);
  const rawFormat = (url.searchParams.get("format") ?? "xlsx").toLowerCase();
  if (rawFormat !== "xlsx" && rawFormat !== "csv") {
    throw new ApiError(CODES.FORMAT, "Format template harus 'xlsx' atau 'csv'.");
  }
  const tpl = await generateTemplate(params.entity, rawFormat, today(ctx));
  return new Response(Buffer.from(tpl.body), {
    status: 200,
    headers: {
      "content-type": tpl.contentType,
      "content-disposition": `attachment; filename="${tpl.fileName}"`,
      "cache-control": "private, no-store",
    },
  });
});
