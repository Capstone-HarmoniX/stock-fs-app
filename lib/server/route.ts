import { unstable_rethrow } from "next/navigation";
import { authenticate, type AuthUser } from "./auth";
import { errorResponse, logRequest } from "./http";

/** Per-request context passed to services. `now` is injectable so the seed can
    replay history with realistic timestamps. */
export interface Ctx {
  userId: string | null;
  now: Date;
}

type Params = Record<string, string>;
type RouteContext<P extends Params> = { params: Promise<P> };

interface Args<P extends Params> {
  req: Request;
  params: P;
  ctx: Ctx;
  user: AuthUser;
}

/** Route handler that requires `Authorization: Bearer` (code 18 otherwise). */
export function authed<P extends Params = Params>(fn: (args: Args<P>) => Promise<Response>) {
  return async (req: Request, route: RouteContext<P>): Promise<Response> => {
    const startedAt = performance.now();
    let userId: string | null = null;
    let res: Response;
    try {
      const user = await authenticate(req);
      userId = user.userId;
      const params = (await route?.params) ?? ({} as P);
      res = await fn({ req, params, user, ctx: { userId: user.userId, now: new Date() } });
    } catch (err) {
      // Let Next's own control-flow errors (e.g. build-time prerender bailout) through.
      unstable_rethrow(err);
      res = errorResponse(err, { req, userId });
    }
    logRequest({ req, userId }, res.status, startedAt);
    return res;
  };
}

/** Route handler without auth (login, refresh). */
export function open(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const startedAt = performance.now();
    let res: Response;
    try {
      res = await fn(req);
    } catch (err) {
      // Let Next's own control-flow errors (e.g. build-time prerender bailout) through.
      unstable_rethrow(err);
      res = errorResponse(err, { req });
    }
    logRequest({ req }, res.status, startedAt);
    return res;
  };
}
