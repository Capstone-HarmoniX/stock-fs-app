/* Response envelope and error codes from the team contract (docs/API_CONTRACT.md §1–2). */

import { logger } from "./logger";

export const CODES = {
  OK: "00",
  EMPTY: "11",
  FORMAT: "12",
  NOT_FOUND: "13",
  INSUFFICIENT_STOCK: "14",
  BAD_PAYMENT_METHOD: "15",
  ALREADY_PAID: "16",
  BAD_LOGIN: "17",
  BAD_TOKEN: "18",
  AI_UNAVAILABLE: "19",
  ALREADY_DELIVERED: "20",
  DUPLICATE: "21",
  CANCELLED: "22",
  NO_CHANGE: "23",
  OVERPAY: "24",
  HAS_HISTORY: "25",
  FORBIDDEN: "26",
  STORAGE_UNAVAILABLE: "27",
  INTERNAL: "99",
} as const;

export type ResponseCode = (typeof CODES)[keyof typeof CODES];

const HTTP_FOR: Record<ResponseCode, number> = {
  "00": 200,
  "11": 400,
  "12": 400,
  "13": 404,
  "14": 409,
  "15": 400,
  "16": 409,
  "17": 401,
  "18": 401,
  "19": 503,
  "20": 409,
  "21": 409,
  "22": 409,
  "23": 400,
  "24": 400,
  "25": 409,
  "26": 403,
  "27": 503,
  "99": 500,
};

export class ApiError extends Error {
  constructor(
    public readonly code: ResponseCode,
    message: string,
    public readonly http: number = HTTP_FOR[code],
  ) {
    super(message);
  }
}

export const notFound = (what = "Data") => new ApiError(CODES.NOT_FOUND, `${what} tidak ditemukan.`);
export const emptyField = (field: string) => new ApiError(CODES.EMPTY, `${field} tidak boleh kosong.`);
export const badFormat = (field: string) => new ApiError(CODES.FORMAT, `Format ${field} tidak valid.`);

export function envelope(code: ResponseCode, message: string, data: unknown, http = HTTP_FOR[code]): Response {
  return Response.json({ responseMessage: message, responseCode: code, data }, { status: http });
}

export const ok = (data: unknown, message = "Data berhasil diambil.") => envelope(CODES.OK, message, data);

/** Where an error happened, for the log line. */
export interface ErrorScope {
  req?: Request;
  userId?: string | null;
}

/** ApiErrors are expected outcomes (validation, not found, …) and go back to
    the client unlogged. Anything else is a bug: logged with its stack, answered
    with code 99. */
export function errorResponse(err: unknown, scope: ErrorScope = {}): Response {
  if (err instanceof ApiError) return envelope(err.code, err.message, null, err.http);
  logger.error({ err, ...requestFields(scope) }, "unexpected API error");
  return envelope(CODES.INTERNAL, "Kesalahan internal server.", null);
}

/** One line per API request: info for 2xx/3xx, warn for 4xx, error for 5xx. */
export function logRequest(scope: ErrorScope, status: number, startedAt: number) {
  const fields = { ...requestFields(scope), status, ms: Math.round(performance.now() - startedAt) };
  const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
  logger[level](fields, `${fields.method} ${fields.path} ${status}`);
}

function requestFields({ req, userId }: ErrorScope) {
  if (!req) return { userId };
  // Path only: query strings can carry search terms and other user input.
  let path = req.url;
  try {
    path = new URL(req.url).pathname;
  } catch {}
  return { method: req.method, path, userId };
}

/** Read a JSON body. Wrong Content-Type → 415, invalid JSON → 12. Empty body → {}. */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") ?? "";
  const text = await req.text();
  if (!text.trim()) return {};
  if (!type.toLowerCase().includes("application/json")) {
    throw new ApiError(CODES.FORMAT, "Content-Type tidak didukung. Gunakan application/json.", 415);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(CODES.FORMAT, "Format body tidak valid. Kirim JSON yang benar.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(CODES.FORMAT, "Format body tidak valid. Kirim objek JSON.");
  }
  return body as Record<string, unknown>;
}

export interface Page {
  page: number;
  limit: number;
  offset: number;
}

export function paged<T>(items: T[], page: Page, total: number) {
  return { items, page: page.page, limit: page.limit, total };
}
