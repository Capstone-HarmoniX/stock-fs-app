import type { Instrumentation } from "next";

/* Server errors Next.js catches itself: page renders, server actions, and route
   handlers outside the authed()/open() wrappers (those log their own errors and
   answer with code 99, so they never reach here). */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  // pino needs Node; the edge runtime falls back to console.
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    console.error("[next] request error", request.method, request.path, err);
    return;
  }
  const { logger } = await import("@/lib/server/logger");
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;
  logger.error(
    {
      err,
      digest,
      method: request.method,
      path: request.path.split("?")[0],
      routePath: context.routePath,
      routeType: context.routeType,
    },
    "unhandled request error",
  );
};
