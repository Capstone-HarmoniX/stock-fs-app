import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Optimistic auth redirect (docs/INTEGRATION.md §4.3, layer 1).
 *
 * Proxy runs before a route renders and can only read cookies, not
 * localStorage, so it checks the token-free `byn_session` cookie set on login.
 * This is deliberately a shallow check: it never calls the API or database.
 * Real protection lives at the API (every `/api/v1` endpoint rejects a missing
 * or invalid token with code 18) and in the client session guard.
 *
 *  - logged out + visiting an app page  → /login?next=<path>
 *  - logged in  + visiting /login       → /
 *
 * The matcher excludes `/api/*` (the API answers 401 itself), `/docs` (its own
 * Basic auth), and Next's static assets.
 */

const SESSION_COOKIE = "byn_session";
const PUBLIC_PATHS = new Set(["/login"]);

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const loggedIn = request.cookies.has(SESSION_COOKIE);
  const isPublic = PUBLIC_PATHS.has(pathname);

  if (!loggedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    // Only keep a safe internal path for ?next= (starts with "/", not "//").
    const target = pathname + search;
    if (target.startsWith("/") && !target.startsWith("//")) {
      url.searchParams.set("next", target);
    }
    return NextResponse.redirect(url);
  }

  if (loggedIn && isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Everything except API routes, the docs, Next internals and static files.
  matcher: ["/((?!api|docs|_next/static|_next/image|favicon.ico|.*\\.[^/]+$).*)"],
};
