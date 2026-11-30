import { ApiError, CODES, badFormat, emptyField, notFound, type Page } from "./http";

/* Field readers that raise the team contract's codes:
   missing / empty → 11 "<field> tidak boleh kosong."
   wrong type / out of range → 12 "Format <field> tidak valid."
   Body values keep their JSON types; query values are strings and get parsed. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export function isRealDate(v: string): boolean {
  if (!DATE.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

interface Opt {
  required?: boolean;
}

export class Fields {
  private constructor(
    private readonly src: Record<string, unknown>,
    private readonly fromQuery: boolean,
  ) {}

  static body(src: Record<string, unknown>) {
    return new Fields(src, false);
  }

  static query(req: Request) {
    return new Fields(Object.fromEntries(new URL(req.url).searchParams), true);
  }

  /** The key was sent (even as null). Used by PATCH to tell "unchanged" from "cleared". */
  has(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.src, name);
  }

  private raw(name: string): unknown {
    const v = this.src[name];
    if (v === undefined || v === null) return undefined;
    if (typeof v === "string" && v.trim() === "") return undefined;
    return v;
  }

  private missing(name: string, opt: Opt) {
    if (opt.required) throw emptyField(name);
    return undefined;
  }

  str(name: string, opt: Opt & { required: true; max?: number }): string;
  str(name: string, opt?: Opt & { max?: number }): string | undefined;
  str(name: string, opt: Opt & { max?: number } = {}): string | undefined {
    const v = this.raw(name);
    if (v === undefined) return this.missing(name, opt);
    if (typeof v !== "string") throw badFormat(name);
    const s = v.trim();
    if (opt.max !== undefined && s.length > opt.max) throw badFormat(name);
    return s;
  }

  int(name: string, opt: Opt & { required: true; min?: number; max?: number }): number;
  int(name: string, opt?: Opt & { min?: number; max?: number }): number | undefined;
  int(name: string, opt: Opt & { min?: number; max?: number } = {}): number | undefined {
    let v = this.raw(name);
    if (v === undefined) return this.missing(name, opt);
    if (this.fromQuery && typeof v === "string") {
      if (!/^-?\d+$/.test(v.trim())) throw badFormat(name);
      v = Number(v);
    }
    if (typeof v !== "number" || !Number.isSafeInteger(v)) throw badFormat(name);
    if (opt.min !== undefined && v < opt.min) throw badFormat(name);
    if (opt.max !== undefined && v > opt.max) throw badFormat(name);
    return v;
  }

  date(name: string, opt: Opt & { required: true }): string;
  date(name: string, opt?: Opt): string | undefined;
  date(name: string, opt: Opt = {}): string | undefined {
    const v = this.raw(name);
    if (v === undefined) return this.missing(name, opt);
    if (typeof v !== "string" || !isRealDate(v.trim())) throw badFormat(name);
    return v.trim();
  }

  oneOf<T extends string>(name: string, values: readonly T[], opt: Opt & { required: true; code?: typeof CODES.BAD_PAYMENT_METHOD; message?: string }): T;
  oneOf<T extends string>(name: string, values: readonly T[], opt?: Opt & { code?: typeof CODES.BAD_PAYMENT_METHOD; message?: string }): T | undefined;
  oneOf<T extends string>(
    name: string,
    values: readonly T[],
    opt: Opt & { code?: typeof CODES.BAD_PAYMENT_METHOD; message?: string } = {},
  ): T | undefined {
    const v = this.raw(name);
    if (v === undefined) return this.missing(name, opt);
    const s = typeof v === "string" ? v.trim().toLowerCase() : v;
    if (!values.includes(s as T)) {
      if (opt.code) throw new ApiError(opt.code, opt.message ?? `Format ${name} tidak valid.`);
      throw badFormat(name);
    }
    return s as T;
  }

  /** Comma-separated list in a query string, each value from `values`. */
  list<T extends string>(name: string, values: readonly T[]): T[] | undefined {
    const v = this.raw(name);
    if (v === undefined) return undefined;
    if (typeof v !== "string") throw badFormat(name);
    const parts = v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (parts.some((p) => !values.includes(p as T))) throw badFormat(name);
    return parts as T[];
  }

  bool(name: string, opt: Opt & { required: true }): boolean;
  bool(name: string, opt?: Opt): boolean | undefined;
  bool(name: string, opt: Opt = {}): boolean | undefined {
    const v = this.raw(name);
    if (v === undefined) return this.missing(name, opt);
    if (v === true || v === "true" || v === "1") return true;
    if (v === false || v === "false" || v === "0") return false;
    throw badFormat(name);
  }

  /** An ID. Anything that isn't a UUID can't exist, so it is "not found" (13). */
  id(name: string, opt: Opt & { required: true; label?: string }): string;
  id(name: string, opt?: Opt & { label?: string }): string | undefined;
  id(name: string, opt: Opt & { label?: string } = {}): string | undefined {
    const v = this.raw(name);
    if (v === undefined) return this.missing(name, opt);
    if (!isUuid(v)) throw notFound(opt.label);
    return v.toLowerCase();
  }

  array(name: string, opt: Opt & { required: true; min?: number; max?: number }): unknown[];
  array(name: string, opt?: Opt & { min?: number; max?: number }): unknown[] | undefined;
  array(name: string, opt: Opt & { min?: number; max?: number } = {}): unknown[] | undefined {
    const v = this.src[name];
    if (v === undefined || v === null) return this.missing(name, opt);
    if (!Array.isArray(v)) throw badFormat(name);
    if (v.length === 0 && opt.required) throw emptyField(name);
    if (opt.min !== undefined && v.length < opt.min) throw emptyField(name);
    if (opt.max !== undefined && v.length > opt.max) throw badFormat(name);
    return v;
  }

  /** page (default 1) and limit (default 20, max 100), per the team contract. */
  page(): Page {
    const page = this.int("page", { min: 1 }) ?? 1;
    const limit = this.int("limit", { min: 1, max: 100 }) ?? 20;
    return { page, limit, offset: (page - 1) * limit };
  }
}

/** Path params: a non-UUID id is "not found". */
export function pathId(value: string, label?: string): string {
  if (!isUuid(value)) throw notFound(label);
  return value.toLowerCase();
}

/** Each element of an array field, read with the same rules (`items[0].qtyDus`). */
export function elementFields(arrayName: string, value: unknown, index: number): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw badFormat(`${arrayName}[${index}]`);
  const prefixed: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) prefixed[`${arrayName}[${index}].${k}`] = v;
  return Fields.body(prefixed);
}
