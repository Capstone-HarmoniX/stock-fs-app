import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";
import { validate } from "@scalar/openapi-parser";

/* API docs: the spec is valid, matches the route handlers 1:1, and /docs is
   behind HTTP Basic auth. No database needed. */

const { openApiDocument } = await import("@/lib/server/openapi");
const docs = await import("@/app/docs/route");
const rawSpec = await import("@/app/docs/openapi.json/route");

const API_ROOT = "app/api/v1";
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

describe("OpenAPI document", () => {
  it("is valid OpenAPI 3.1", async () => {
    const { valid, errors } = await validate(openApiDocument());
    assert.ok(valid, JSON.stringify(errors, null, 2));
  });

  it("documents exactly the route handlers that exist", async () => {
    const fromCode = new Set<string>();
    for (const file of routeFiles(API_ROOT)) {
      const url = "/" + relative(API_ROOT, file).split(sep).slice(0, -1).join("/").replace(/\[(\w+)\]/g, "{$1}");
      const mod = await import(`@/${file.replace(/\.ts$/, "")}`);
      for (const m of METHODS) if (typeof mod[m] === "function") fromCode.add(`${m} ${url}`);
    }
    const fromSpec = new Set<string>();
    for (const [url, ops] of Object.entries(openApiDocument().paths)) {
      for (const m of Object.keys(ops)) fromSpec.add(`${m.toUpperCase()} ${url}`);
    }
    assert.deepEqual([...fromCode].filter((x) => !fromSpec.has(x)), [], "route handlers missing from the docs");
    assert.deepEqual([...fromSpec].filter((x) => !fromCode.has(x)), [], "documented endpoints with no handler");
  });

  it("gives every operation a 200 and a 500 response", () => {
    for (const [url, ops] of Object.entries(openApiDocument().paths)) {
      for (const [m, op] of Object.entries(ops as Record<string, { responses: Record<string, unknown> }>)) {
        assert.ok(op.responses["200"] && op.responses["500"], `${m} ${url}`);
      }
    }
  });
});

describe("/docs Basic auth", () => {
  const get = (handler: (r: Request) => Promise<Response>, auth?: string) =>
    handler(new Request("http://test.local/docs", { headers: auth ? { authorization: auth } : {} }));
  const basic = (u: string, p: string) => `Basic ${Buffer.from(`${u}:${p}`).toString("base64")}`;

  it("is off (404) when no credentials are configured", async () => {
    delete process.env.DOCS_USERNAME;
    delete process.env.DOCS_PASSWORD;
    assert.equal((await get(docs.GET, basic("a", "b"))).status, 404);
  });

  it("asks for credentials and rejects wrong ones", async () => {
    process.env.DOCS_USERNAME = "team";
    process.env.DOCS_PASSWORD = "s3cret:with-colon";
    for (const auth of [undefined, basic("team", "wrong"), basic("other", "s3cret:with-colon"), "Bearer xyz", "Basic !!!"]) {
      const res = await get(docs.GET, auth);
      assert.equal(res.status, 401, String(auth));
      assert.match(res.headers.get("www-authenticate") ?? "", /^Basic realm=/);
    }
    assert.equal((await get(rawSpec.GET)).status, 401);
  });

  it("serves the Scalar page and the raw spec with the right credentials", async () => {
    const auth = basic("team", "s3cret:with-colon");
    const page = await get(docs.GET, auth);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") ?? "", /text\/html/);
    assert.equal(page.headers.get("cache-control"), "private, no-store");
    const html = await page.text();
    assert.match(html, /BYN API Docs/);
    assert.match(html, /\/auth\/login/, "spec is embedded in the page");

    const spec = await get(rawSpec.GET, auth);
    assert.equal(spec.status, 200);
    assert.equal(((await spec.json()) as { openapi: string }).openapi, "3.1.0");
  });
});
