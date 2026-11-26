import { createHash, timingSafeEqual } from "node:crypto";

/* HTTP Basic auth for the API docs (/docs). Credentials come from
   DOCS_USERNAME / DOCS_PASSWORD; when either is unset the docs are off (404). */

const REALM = 'Basic realm="BYN API Docs", charset="UTF-8"';

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
/** Constant-time compare that doesn't leak the length. */
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** null when the request may see the docs, otherwise the response to send. */
export function docsGuard(req: Request): Response | null {
  // Read the request first: it makes Next treat /docs as dynamic. Checking the
  // env first let the build prerender (and cache) the "docs off" 404.
  const header = req.headers.get("authorization") ?? "";
  const user = process.env.DOCS_USERNAME;
  const pass = process.env.DOCS_PASSWORD;
  if (!user || !pass) return new Response("Not found", { status: 404 });

  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(header.trim());
  if (match) {
    const decoded = Buffer.from(match[1], "base64").toString("utf8");
    const sep = decoded.indexOf(":");
    if (sep >= 0) {
      const okUser = same(decoded.slice(0, sep), user);
      const okPass = same(decoded.slice(sep + 1), pass);
      if (okUser && okPass) return null;
    }
  }
  return new Response("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": REALM, "Cache-Control": "no-store" },
  });
}

/** Headers for every docs response: never cached by shared caches, never indexed. */
export const DOCS_HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
