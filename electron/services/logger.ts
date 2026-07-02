// electron/services/logger.ts
//
// Centralized, leveled logger for the main process. Writes timestamped lines to
// stdout and to a rotating-ish log file under the app's userData directory so we
// can diagnose issues on user machines without a devtools console.

import { app } from "electron"
import fs from "node:fs"
import path from "node:path"

export type LogLevel = "debug" | "info" | "warn" | "error"

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
}

class Logger {
  private minLevel: LogLevel = process.env.NODE_ENV === "development" ? "debug" : "info"
  private stream: fs.WriteStream | null = null
  private filePath: string | null = null

  /** Lazily open the log file (app.getPath is only valid after app is ready). */
  private ensureStream(): void {
    if (this.stream) return
    try {
      const dir = path.join(app.getPath("userData"), "logs")
      fs.mkdirSync(dir, { recursive: true })
      this.filePath = path.join(dir, "main.log")
      // Truncate if the file grew beyond ~2MB to avoid unbounded growth.
      try {
        const stat = fs.statSync(this.filePath)
        if (stat.size > 2 * 1024 * 1024) fs.truncateSync(this.filePath, 0)
      } catch {
        /* file may not exist yet — fine */
      }
      this.stream = fs.createWriteStream(this.filePath, { flags: "a" })
    } catch (err) {
      // If we cannot open a file (permissions, etc.), keep console-only logging.
      console.error("[logger] Failed to open log file:", err)
    }
  }

  public setLevel(level: LogLevel): void {
    this.minLevel = level
  }

  public getFilePath(): string | null {
    return this.filePath
  }

  private write(level: LogLevel, scope: string, args: unknown[]): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.minLevel]) return

    const ts = new Date().toISOString()
    const text = args
      .map((a) => {
        if (a instanceof Error) return a.stack || a.message
        if (typeof a === "object") {
          try {
            return JSON.stringify(a)
          } catch {
            return String(a)
          }
        }
        return String(a)
      })
      .join(" ")

    const line = `${ts} [${level.toUpperCase()}] [${scope}] ${text}`

    // Console (dev + captured by Electron in prod)
    const consoleFn =
      level === "error" ? console.error : level === "warn" ? console.warn : console.log
    consoleFn(line)

    // File
    this.ensureStream()
    this.stream?.write(line + "\n")
  }

  public debug(scope: string, ...args: unknown[]): void {
    this.write("debug", scope, args)
  }
  public info(scope: string, ...args: unknown[]): void {
    this.write("info", scope, args)
  }
  public warn(scope: string, ...args: unknown[]): void {
    this.write("warn", scope, args)
  }
  public error(scope: string, ...args: unknown[]): void {
    this.write("error", scope, args)
  }
}

export const logger = new Logger()
