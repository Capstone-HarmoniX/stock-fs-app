import pino, { type Logger } from "pino";
import pretty from "pino-pretty";

/* Server-side logger (Node runtime only: pino does not run on the edge).

   Production writes one JSON object per line to stdout, ready for any log
   collector. Development pretty-prints instead. pino-pretty is used as a plain
   stream, not as a pino `transport`: transports load their target in a worker
   thread from a file path, which breaks once Next bundles the server.

   LOG_LEVEL overrides the level (trace, debug, info, warn, error, fatal, silent).
   LOG_PRETTY=false keeps JSON output in development. */

const isProd = process.env.NODE_ENV === "production";
const usePretty = !isProd && process.env.LOG_PRETTY !== "false";

function createLogger(): Logger {
  const options: pino.LoggerOptions = {
    level: process.env.LOG_LEVEL || (isProd ? "info" : "debug"),
    base: { app: "stock-fs-app", env: process.env.NODE_ENV },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "headers.authorization",
        "headers.cookie",
        "*.password",
        "*.accessToken",
        "*.refreshToken",
        "*.token",
      ],
      censor: "[redacted]",
    },
  };
  if (!usePretty) return pino(options);
  return pino(options, pretty({ colorize: true, sync: true, translateTime: "SYS:HH:MM:ss.l", ignore: "pid,hostname,app,env" }));
}

/* In dev, Next re-evaluates modules on every change: reuse one logger. */
const globalForLogger = globalThis as unknown as { __bynLogger?: Logger };

export const logger: Logger = globalForLogger.__bynLogger ?? createLogger();
if (!isProd) globalForLogger.__bynLogger = logger;
