"use client";

/**
 * API client for the backend under `/api/v1` (see docs/INTEGRATION.md §2–3).
 *
 * Responsibilities:
 *  - prefix `/api/v1`, send JSON, attach `Authorization: Bearer <token>`
 *  - unwrap the `{ responseMessage, responseCode, data }` envelope: return
 *    `data` on code "00", otherwise throw an `ApiError` carrying the code
 *    and the server's Indonesian message
 *  - token lifecycle: refresh once on code 18 (or just before expiry), retry,
 *    and never run two refreshes at the same time; on refresh failure, clear
 *    the session and send the user to `/login`
 *  - a `toResult` adapter so FormDrawer / PayDrawer keep their `Result` shape
 */

import { clearSession, getSession, sessionFromAuth, saveSession, type ApiUser } from "./session";

/** A domain result, used by the drawers: ok with a value, or an error message. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const BASE = "/api/v1";
/** Refresh proactively when the token has this long or less to live. */
const REFRESH_SKEW_MS = 60_000;

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly http: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface Envelope<T> {
  responseMessage: string;
  responseCode: string;
  data: T | null;
}

interface AuthResponse {
  token: string;
  expiresIn: number;
  refreshToken: string;
  user: ApiUser;
}

/** A single in-flight refresh shared by every caller that hits a 401 at once. */
let refreshing: Promise<string | null> | null = null;

/**
 * When a refresh fails, the session is cleared and this fires. The guard
 * around `app/(app)` subscribes (via `onSessionChange`) and navigates to
 * `/login` with `useRouter`; the client never touches `window.location`
 * itself (Next.js owns internal navigation).
 */
function endSession() {
  clearSession();
}

async function doRefresh(): Promise<string | null> {
  const session = getSession();
  if (!session?.refreshToken) return null;
  try {
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
    const body = (await res.json()) as Envelope<AuthResponse>;
    if (body.responseCode !== "00" || !body.data) return null;
    const next = sessionFromAuth(body.data);
    saveSession(next);
    return next.token;
  } catch {
    return null;
  }
}

/** Ensure only one refresh runs; concurrent callers await the same promise. */
function refreshOnce(): Promise<string | null> {
  refreshing ??= doRefresh().finally(() => { refreshing = null; });
  return refreshing;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** JSON body; serialised automatically. */
  body?: unknown;
  /** Query string params; `undefined` / `null` values are dropped. */
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Set false for the auth endpoints that take no Bearer token. */
  auth?: boolean;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const url = `${BASE}${path.startsWith("/") ? path : `/${path}`}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function send<T>(path: string, options: RequestOptions, token: string | null): Promise<Envelope<T>> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.auth !== false && token) headers["authorization"] = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(buildUrl(path, options.query), {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    // Abort (navigation/cleanup) and network failures are not API errors.
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("99", "Tidak bisa terhubung ke server. Coba lagi.", 0);
  }
  // Every endpoint returns the envelope, including errors; parse defensively.
  try {
    return (await res.json()) as Envelope<T>;
  } catch {
    throw new ApiError("99", "Respons server tidak valid. Coba lagi.", res.status);
  }
}

/**
 * Core request. Returns `data` on success, throws `ApiError` otherwise.
 * On code 18 (and when not an auth call) it refreshes once and retries.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const session = getSession();
  let token = session?.token ?? null;

  // Proactive refresh: avoid a guaranteed 18 when the token is about to expire.
  if (options.auth !== false && session && session.expiresAt - Date.now() <= REFRESH_SKEW_MS) {
    token = (await refreshOnce()) ?? token;
  }

  let body = await send<T>(path, options, token);

  if (body.responseCode === "18" && options.auth !== false) {
    const fresh = await refreshOnce();
    if (!fresh) {
      endSession();
      throw new ApiError("18", body.responseMessage, 401);
    }
    body = await send<T>(path, options, fresh);
    if (body.responseCode === "18") {
      endSession();
      throw new ApiError("18", body.responseMessage, 401);
    }
  }

  if (body.responseCode !== "00") {
    throw new ApiError(body.responseCode, body.responseMessage, 0);
  }
  return body.data as T;
}

/** Authenticated download of a non-JSON response, with the same token refresh. */
export async function apiDownload(path: string, query?: RequestOptions["query"]): Promise<Response> {
  const session = getSession();
  let token = session?.token ?? null;
  if (session && session.expiresAt - Date.now() <= REFRESH_SKEW_MS) token = (await refreshOnce()) ?? token;
  const get = async (bearer: string | null) => {
    try {
      return await fetch(buildUrl(path, query), { headers: bearer ? { authorization: `Bearer ${bearer}` } : undefined });
    } catch {
      throw new ApiError("99", "Tidak bisa terhubung ke server. Coba lagi.", 0);
    }
  };
  let res = await get(token);
  if (res.status === 401) {
    const fresh = await refreshOnce();
    if (fresh) res = await get(fresh);
    if (res.status === 401) endSession();
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as Envelope<null> | null;
    throw new ApiError(body?.responseCode ?? "99", body?.responseMessage ?? "Gagal mengunduh file.", res.status);
  }
  return res;
}

export const api = {
  get: <T>(path: string, query?: RequestOptions["query"], signal?: AbortSignal) =>
    apiRequest<T>(path, { method: "GET", query, signal }),
  post: <T>(path: string, body?: unknown, query?: RequestOptions["query"]) =>
    apiRequest<T>(path, { method: "POST", body, query }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PATCH", body }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PUT", body }),
  del: <T>(path: string) => apiRequest<T>(path, { method: "DELETE" }),
};

/**
 * Run an API call and fold it into the `Result` shape the drawers expect:
 * `{ ok: true, value }` or `{ ok: false, error }` with the server's message.
 * Re-throws non-API errors (network/abort) so callers can handle them.
 */
export async function toResult<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, error: err.message };
    throw err;
  }
}
