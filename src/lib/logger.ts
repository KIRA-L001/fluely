// src/lib/logger.ts
// Lightweight renderer logger with consistent scoped prefixes. In production we
// keep warnings/errors; debug/info are suppressed.

const isDev = import.meta.env?.DEV ?? true

type Level = "debug" | "info" | "warn" | "error"

function log(level: Level, scope: string, args: unknown[]) {
  if (!isDev && (level === "debug" || level === "info")) return
  const prefix = `[${scope}]`
  const fn =
    level === "error" ? console.error : level === "warn" ? console.warn : console.log
  fn(prefix, ...args)
}

export const logger = {
  debug: (scope: string, ...args: unknown[]) => log("debug", scope, args),
  info: (scope: string, ...args: unknown[]) => log("info", scope, args),
  warn: (scope: string, ...args: unknown[]) => log("warn", scope, args),
  error: (scope: string, ...args: unknown[]) => log("error", scope, args)
}
