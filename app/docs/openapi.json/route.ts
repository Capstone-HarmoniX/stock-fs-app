import { DOCS_HEADERS, docsGuard } from "@/lib/server/docs-auth";
import { openApiDocument } from "@/lib/server/openapi";

/** Raw OpenAPI document (same Basic auth as /docs), for codegen and Postman import. */
export async function GET(req: Request) {
  return docsGuard(req) ?? Response.json(openApiDocument(), { headers: DOCS_HEADERS });
}
