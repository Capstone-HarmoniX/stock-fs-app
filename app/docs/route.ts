import { ApiReference } from "@scalar/nextjs-api-reference";
import { DOCS_HEADERS, docsGuard } from "@/lib/server/docs-auth";
import { openApiDocument } from "@/lib/server/openapi";

/* Interactive API reference (Scalar), behind HTTP Basic auth.
   The spec is embedded in the page, so no second (unauthenticated) fetch is needed. */

const reference = ApiReference(
  {
    content: openApiDocument(),
    pageTitle: "BYN API Docs",
    metaData: { title: "BYN API Docs", robots: "noindex, nofollow" },
    hideClientButton: false,
    defaultHttpClient: { targetKey: "js", clientKey: "fetch" },
  },
  { headers: DOCS_HEADERS },
);

export async function GET(req: Request) {
  return docsGuard(req) ?? reference();
}
