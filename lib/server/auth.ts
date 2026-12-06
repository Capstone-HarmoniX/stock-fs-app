import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { jwtVerify, SignJWT, type JWTPayload } from "jose";
import { getDb, schema } from "@/lib/db";
import { ApiError, CODES } from "./http";

/* Own auth: passwords are hashed with scrypt and stored in profiles.password_hash;
   access/refresh tokens are HS256 JWTs signed with AUTH_JWT_SECRET. */

export interface AuthUser {
  userId: string;
  username: string;
  name: string;
  role: "owner" | "staff";
}

const ISSUER = "byn-api";
const ACCESS_TTL_SECONDS = 60 * 60; // 1 hour
const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

const badToken = () => new ApiError(CODES.BAD_TOKEN, "Token tidak valid atau kedaluwarsa, silakan login ulang.");
const badLogin = () => new ApiError(CODES.BAD_LOGIN, "Username atau password salah.");

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_JWT_SECRET must be set (min 32 characters).");
  return new TextEncoder().encode(secret);
}

/* ---------------------------------------------------------------- passwords */

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  const [scheme, saltHex, hashHex] = (stored ?? "").split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/* ------------------------------------------------------------------- tokens */

type TokenType = "access" | "refresh";

function sign(userId: string, typ: TokenType, ttl: number): Promise<string> {
  return new SignJWT({ typ })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${ttl}s`)
    .sign(secretKey());
}

async function verify(token: string, typ: TokenType): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, secretKey(), { issuer: ISSUER, algorithms: ["HS256"] });
  if (payload.typ !== typ || !payload.sub) throw new Error("wrong token type");
  return payload;
}

export interface Session {
  token: string;
  expiresIn: number;
  refreshToken: string;
  user: AuthUser;
}

async function issueSession(user: AuthUser): Promise<Session> {
  return {
    token: await sign(user.userId, "access", ACCESS_TTL_SECONDS),
    expiresIn: ACCESS_TTL_SECONDS,
    refreshToken: await sign(user.userId, "refresh", REFRESH_TTL_SECONDS),
    user,
  };
}

/* -------------------------------------------------------------------- users */

export async function profileById(userId: string): Promise<AuthUser | null> {
  const [p] = await getDb().select().from(schema.profiles).where(eq(schema.profiles.id, userId)).limit(1);
  return p ? { userId: p.id, username: p.username, name: p.name, role: p.role } : null;
}

export async function authenticate(req: Request): Promise<AuthUser> {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) throw badToken();
  let sub: string;
  try {
    sub = (await verify(match[1], "access")).sub as string;
  } catch {
    throw badToken();
  }
  const user = await profileById(sub);
  if (!user) throw badToken();
  return user;
}

export async function login(username: string, password: string): Promise<Session> {
  const [p] = await getDb()
    .select()
    .from(schema.profiles)
    .where(sql`lower(${schema.profiles.username}) = lower(${username})`)
    .limit(1);
  // Hash even when the user is unknown so timing does not reveal valid usernames.
  const valid = verifyPassword(password, p?.passwordHash ?? "scrypt$00$00");
  if (!p || !valid) throw badLogin();
  return issueSession({ userId: p.id, username: p.username, name: p.name, role: p.role });
}

export async function refresh(refreshToken: string): Promise<Session> {
  let sub: string;
  try {
    sub = (await verify(refreshToken, "refresh")).sub as string;
  } catch {
    throw badToken();
  }
  const user = await profileById(sub);
  if (!user) throw badToken();
  return issueSession(user);
}

/** Create a user, or reset the password of an existing one (same username). */
export async function upsertUser(input: {
  username: string;
  password: string;
  name?: string;
  role?: "owner" | "staff";
}): Promise<string> {
  const username = input.username.trim().toLowerCase();
  if (!/^[a-z0-9._]{3,50}$/.test(username)) throw new Error("Username must be 3-50 chars of a-z, 0-9, '.' or '_'.");
  if (input.password.length < 8) throw new Error("Password must be at least 8 characters.");
  const db = getDb();
  const passwordHash = hashPassword(input.password);
  const [existing] = await db.select({ id: schema.profiles.id }).from(schema.profiles).where(sql`lower(${schema.profiles.username}) = ${username}`).limit(1);
  if (existing) {
    await db.update(schema.profiles).set({ passwordHash }).where(eq(schema.profiles.id, existing.id));
    return existing.id;
  }
  const [row] = await db
    .insert(schema.profiles)
    .values({ username, passwordHash, name: input.name ?? "", role: input.role ?? "owner" })
    .returning({ id: schema.profiles.id });
  return row.id;
}
