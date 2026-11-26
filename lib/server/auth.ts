import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { eq, sql } from "drizzle-orm";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { getDb, schema } from "@/lib/db";
import { ApiError, CODES } from "./http";

/* Login goes through Supabase Auth; the API accepts the Supabase access token
   as `Authorization: Bearer`. Usernames are mapped to the auth email via
   profiles (team contract 3.1 logs in with a username). */

export interface AuthUser {
  userId: string;
  username: string;
  name: string;
  role: "owner" | "staff";
}

const badToken = () => new ApiError(CODES.BAD_TOKEN, "Token tidak valid atau kedaluwarsa, silakan login ulang.");
const badLogin = () => new ApiError(CODES.BAD_LOGIN, "Username atau password salah.");

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/** Verify a Supabase access token. Uses the legacy HS256 secret when
    SUPABASE_JWT_SECRET is set, otherwise the project's public JWKS. */
async function verifyJwt(token: string): Promise<JWTPayload> {
  const opts = { audience: "authenticated" };
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (secret) return (await jwtVerify(token, new TextEncoder().encode(secret), opts)).payload;
  jwks ??= createRemoteJWKSet(new URL("/auth/v1/.well-known/jwks.json", env("NEXT_PUBLIC_SUPABASE_URL")));
  return (await jwtVerify(token, jwks, opts)).payload;
}

export async function profileById(userId: string): Promise<AuthUser | null> {
  const [p] = await getDb().select().from(schema.profiles).where(eq(schema.profiles.id, userId)).limit(1);
  return p ? { userId: p.id, username: p.username, name: p.name, role: p.role } : null;
}

export async function authenticate(req: Request): Promise<AuthUser> {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) throw badToken();
  let payload: JWTPayload;
  try {
    payload = await verifyJwt(match[1]);
  } catch {
    throw badToken();
  }
  if (!payload.sub) throw badToken();
  const user = await profileById(payload.sub);
  if (!user) throw badToken();
  return user;
}

function supabase(): SupabaseClient {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Supabase admin client (service role). Used by the seed to create the owner. */
export function supabaseAdmin(): SupabaseClient {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export interface Session {
  token: string;
  expiresIn: number;
  refreshToken: string;
  user: AuthUser;
}

export async function login(username: string, password: string): Promise<Session> {
  const rows = await getDb().execute<{ id: string; email: string | null }>(sql`
    select u.id, u.email from public.profiles p
    join auth.users u on u.id = p.id
    where lower(p.username) = lower(${username})
    limit 1`);
  const row = rows[0];
  if (!row?.email) throw badLogin();

  const { data, error } = await supabase().auth.signInWithPassword({ email: row.email, password });
  if (error || !data.session) {
    if (error && error.status && error.status >= 500) throw error;
    throw badLogin();
  }
  const user = await profileById(row.id);
  if (!user) throw badLogin();
  return {
    token: data.session.access_token,
    expiresIn: data.session.expires_in,
    refreshToken: data.session.refresh_token,
    user,
  };
}

export async function refresh(refreshToken: string): Promise<Session> {
  const { data, error } = await supabase().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session || !data.user) throw badToken();
  const user = await profileById(data.user.id);
  if (!user) throw badToken();
  return {
    token: data.session.access_token,
    expiresIn: data.session.expires_in,
    refreshToken: data.session.refresh_token,
    user,
  };
}
