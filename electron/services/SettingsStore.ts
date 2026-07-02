// electron/services/SettingsStore.ts
//
// Minimal, dependency-free persisted settings store. We deliberately avoid
// `electron-store` (v9+ is ESM-only and would crash our CommonJS main process)
// and just read/write a JSON file in userData.

import { app } from "electron"
import fs from "node:fs"
import path from "node:path"
import { AppSettings } from "./types"
import { logger } from "./logger"

const DEFAULTS: AppSettings = {
  // Groq is the default: OpenAI-compatible, extremely fast inference, and a
  // generous free tier. The fastest chat model is llama-3.1-8b-instant.
  provider: "groq",
  model: "llama-3.1-8b-instant",
  geminiApiKey: "",
  groqApiKey: "",
  openaiApiKey: "",
  openaiBaseUrl: "https://api.openai.com/v1",
  ollamaUrl: "http://localhost:11434",
  captureIntervalSec: 0,
  theme: "dark",
  systemPrompt:
    "You are Wingman AI, a helpful, proactive desktop assistant for any kind of problem or situation. Analyze the situation, give a clear answer, and when useful suggest concrete next steps. Use Markdown for formatting and fenced code blocks for code."
}

export class SettingsStore {
  private filePath: string
  private cache: AppSettings

  constructor() {
    this.filePath = path.join(app.getPath("userData"), "settings.json")
    this.cache = this.load()
  }

  private load(): AppSettings {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, "utf-8")
        const parsed = JSON.parse(raw) as Partial<AppSettings>
        // Merge with defaults so new fields are always present.
        return { ...DEFAULTS, ...parsed }
      }
    } catch (err) {
      logger.error("SettingsStore", "Failed to load settings, using defaults", err)
    }
    return { ...DEFAULTS }
  }

  private persist(): void {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.cache, null, 2), "utf-8")
    } catch (err) {
      logger.error("SettingsStore", "Failed to persist settings", err)
    }
  }

  /** Returns a copy so callers cannot mutate the cache directly. */
  public getAll(): AppSettings {
    return { ...this.cache }
  }

  public get<K extends keyof AppSettings>(key: K): AppSettings[K] {
    return this.cache[key]
  }

  public update(patch: Partial<AppSettings>): AppSettings {
    this.cache = { ...this.cache, ...patch }
    this.persist()
    logger.info("SettingsStore", "Settings updated:", Object.keys(patch).join(", "))
    return this.getAll()
  }

  /**
   * Resolve the effective Gemini API key: stored value first, then env fallback.
   * This implements the "Settings UI + .env fallback" behaviour.
   */
  public resolveGeminiKey(): string {
    return this.cache.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || ""
  }

  public resolveOpenAiKey(): string {
    return this.cache.openaiApiKey?.trim() || process.env.OPENAI_API_KEY?.trim() || ""
  }

  public resolveGroqKey(): string {
    return this.cache.groqApiKey?.trim() || process.env.GROQ_API_KEY?.trim() || ""
  }
}
