// electron/services/GeminiService.ts
//
// Google Gemini provider. Adds the production concerns the original LLMHelper
// lacked: configurable model, exponential backoff on 429s (honouring the
// server's retry hint), typed/friendly error classification, request timeouts,
// streaming, and multimodal (image + audio) input.

import { GoogleGenerativeAI, GenerativeModel, Content, Part } from "@google/generative-ai"
import {
  AIProvider,
  AIError,
  AIErrorKind,
  ConnectionTestResult,
  GenerateOptions,
  StreamCallbacks,
  ChatTurn,
  MediaPart
} from "./types"
import { logger } from "./logger"

const DEFAULT_TIMEOUT_MS = 60_000
const MAX_RETRIES = 4

export class GeminiService implements AIProvider {
  public readonly id = "gemini" as const
  private genAI: GoogleGenerativeAI
  private model: GenerativeModel
  private modelName: string
  private systemPrompt: string

  constructor(apiKey: string, model = "gemini-2.5-flash", systemPrompt = "") {
    if (!apiKey) {
      throw new AIError("invalid_key", "No Gemini API key provided.")
    }
    this.genAI = new GoogleGenerativeAI(apiKey)
    this.modelName = model
    this.systemPrompt = systemPrompt
    this.model = this.buildModel(model)
    logger.info("GeminiService", `Initialized with model ${model}`)
  }

  /**
   * Build the model with a low-latency generation config. The biggest speed win
   * for gemini-2.5-flash is disabling "thinking" (thinkingBudget: 0), which
   * otherwise spends several seconds reasoning before the first token. We also
   * cap output length so full answers complete quickly.
   */
  private buildModel(model: string): GenerativeModel {
    // `any` because the legacy SDK's types don't include thinkingConfig, but the
    // v1beta REST API (which the SDK forwards to) does.
    const generationConfig: any = {
      temperature: 0.6,
      maxOutputTokens: 1024
    }
    if (/2\.5-flash/.test(model)) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 }
    }
    return this.genAI.getGenerativeModel({ model, generationConfig })
  }

  public getModel(): string {
    return this.modelName
  }

  public setModel(model: string): void {
    if (model === this.modelName) return
    this.modelName = model
    this.model = this.buildModel(model)
    logger.info("GeminiService", `Switched model to ${model}`)
  }

  // ---- Error handling --------------------------------------------------------

  /** Convert an arbitrary SDK/network error into a typed AIError. */
  private classify(err: unknown): AIError {
    if (err instanceof AIError) return err

    const anyErr = err as { status?: number; message?: string; name?: string }
    const message = anyErr?.message || String(err)
    const status = anyErr?.status
    const lower = message.toLowerCase()

    // Abort / timeout
    if (anyErr?.name === "AbortError" || lower.includes("aborted")) {
      return new AIError("timeout", "Request timed out or was cancelled.", false)
    }

    // Rate limit / quota (429)
    if (status === 429 || lower.includes("429") || lower.includes("too many requests")) {
      // A free-tier "limit: 0" is a hard quota problem, not a transient burst.
      const isHardQuota = lower.includes("limit: 0") || lower.includes("quota exceeded")
      const retryAfterMs = this.parseRetryAfter(message)
      if (isHardQuota && !retryAfterMs) {
        return new AIError("quota", message, false)
      }
      return new AIError("rate_limit", message, true, retryAfterMs ?? 2_000)
    }

    // Auth
    if (
      status === 401 ||
      status === 403 ||
      lower.includes("api key not valid") ||
      lower.includes("api_key_invalid") ||
      lower.includes("permission denied")
    ) {
      return new AIError("invalid_key", message, false)
    }

    // Bad request (unsupported model / mime / etc.)
    if (status === 400 || lower.includes("400")) {
      return new AIError("bad_request", message, false)
    }

    // Transient server errors
    if (status === 500 || status === 503 || lower.includes("503") || lower.includes("overloaded")) {
      return new AIError("network", message, true, 1_500)
    }

    // Network layer
    if (
      lower.includes("fetch failed") ||
      lower.includes("network") ||
      lower.includes("enotfound") ||
      lower.includes("econnrefused") ||
      lower.includes("etimedout")
    ) {
      return new AIError("network", message, true, 1_500)
    }

    return new AIError("unknown", message, false)
  }

  /** Parse "retry in 42.95s" or "retryDelay: 43s" hints from the 429 body. */
  private parseRetryAfter(message: string): number | undefined {
    const m =
      message.match(/retry in\s+([\d.]+)s/i) || message.match(/retryDelay[":\s]+([\d.]+)s/i)
    if (m) {
      const seconds = parseFloat(m[1])
      if (!Number.isNaN(seconds)) return Math.min(seconds * 1000, 30_000)
    }
    return undefined
  }

  /**
   * Run `fn` with exponential backoff + jitter for retryable errors.
   * `onRetry(err, delayMs)` reports each wait so the UI can show a live status
   * instead of appearing to hang. Rate-limit waits are bounded to at most one
   * long retry so the user isn't stuck for ~100s on an exhausted free tier.
   */
  private async withRetry<T>(
    fn: () => Promise<T>,
    label: string,
    onRetry?: (err: AIError, delayMs: number) => void
  ): Promise<T> {
    let lastErr: AIError | undefined
    let rateLimitRetries = 0
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        return await fn()
      } catch (raw) {
        const err = this.classify(raw)
        lastErr = err

        // Cap long rate-limit waits: allow at most one retry with the server's
        // suggested delay, then surface the error with guidance.
        const isRateLimit = err.kind === "rate_limit"
        if (isRateLimit && rateLimitRetries >= 1) {
          logger.error("GeminiService", `${label} still rate limited after retry`)
          throw err
        }

        if (!err.retryable || attempt === MAX_RETRIES) {
          logger.error("GeminiService", `${label} failed (${err.kind}):`, err.message)
          throw err
        }
        if (isRateLimit) rateLimitRetries++

        // Prefer server hint; otherwise exponential backoff with jitter.
        const base = err.retryAfterMs ?? 1_000 * Math.pow(2, attempt)
        const jitter = Math.random() * 400
        const delay = Math.min(base + jitter, 30_000)
        logger.warn(
          "GeminiService",
          `${label} attempt ${attempt + 1} hit ${err.kind}; retrying in ${Math.round(delay)}ms`
        )
        onRetry?.(err, delay)
        await new Promise((r) => setTimeout(r, delay))
      }
    }
    throw lastErr ?? new AIError("unknown", "Retry loop exhausted")
  }

  // ---- Request building ------------------------------------------------------

  private mediaToParts(media?: MediaPart[]): Part[] {
    if (!media?.length) return []
    return media.map((m) => ({
      inlineData: { data: m.data, mimeType: m.mimeType }
    }))
  }

  private historyToContents(history?: ChatTurn[]): Content[] {
    if (!history?.length) return []
    return history.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }]
    }))
  }

  /** Build the full `contents` array: system + history + current user turn. */
  private buildContents(prompt: string, opts?: GenerateOptions): Content[] {
    const contents: Content[] = []

    if (this.systemPrompt) {
      // Gemini has no dedicated system role in this SDK path; prepend as a user turn.
      contents.push({ role: "user", parts: [{ text: this.systemPrompt }] })
      contents.push({ role: "model", parts: [{ text: "Understood." }] })
    }

    contents.push(...this.historyToContents(opts?.history))

    const userParts: Part[] = [{ text: prompt }, ...this.mediaToParts(opts?.media)]
    contents.push({ role: "user", parts: userParts })

    return contents
  }

  /** Merge an external abort signal with an internal timeout. */
  private makeSignal(external?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
    const onAbort = () => controller.abort()
    external?.addEventListener("abort", onAbort)
    return {
      signal: controller.signal,
      cleanup: () => {
        clearTimeout(timeout)
        external?.removeEventListener("abort", onAbort)
      }
    }
  }

  // ---- Public API ------------------------------------------------------------

  public async generate(prompt: string, opts?: GenerateOptions): Promise<string> {
    return this.withRetry(async () => {
      const { signal, cleanup } = this.makeSignal(opts?.signal)
      try {
        const result = await this.model.generateContent(
          { contents: this.buildContents(prompt, opts) },
          { signal }
        )
        return result.response.text()
      } finally {
        cleanup()
      }
    }, "generate")
  }

  public async generateStream(
    prompt: string,
    callbacks: StreamCallbacks,
    opts?: GenerateOptions
  ): Promise<void> {
    try {
      await this.withRetry(async () => {
        const { signal, cleanup } = this.makeSignal(opts?.signal)
        let full = ""
        try {
          const result = await this.model.generateContentStream(
            { contents: this.buildContents(prompt, opts) },
            { signal }
          )
          for await (const chunk of result.stream) {
            const delta = chunk.text()
            if (delta) {
              full += delta
              callbacks.onChunk(delta)
            }
          }
          callbacks.onDone(full)
        } finally {
          cleanup()
        }
      }, "generateStream", (err) => {
        // Report the wait so the UI shows a status instead of appearing to hang.
        callbacks.onStatus?.(err.friendly())
      })
    } catch (err) {
      callbacks.onError(this.classify(err))
    }
  }

  public async testConnection(): Promise<ConnectionTestResult> {
    try {
      const text = await this.generate("Reply with the single word: OK")
      return { success: !!text }
    } catch (err) {
      const e = this.classify(err)
      return { success: false, error: e.friendly() }
    }
  }

  /** Transcribe audio verbatim (returns only the spoken text). */
  public async transcribe(base64: string, mimeType: string): Promise<string> {
    const text = await this.generate(
      "Transcribe this audio verbatim. Return ONLY the exact words spoken, with no commentary, labels, or quotation marks. If nothing is said, return an empty string.",
      { media: [{ data: base64, mimeType }] }
    )
    return text.trim()
  }

  /**
   * Analyze inline media (image or audio) with an instruction. Returns natural
   * language (not JSON) suitable for the chat/transcript panes.
   */
  public async analyzeMedia(
    instruction: string,
    media: MediaPart,
    history?: ChatTurn[]
  ): Promise<string> {
    return this.generate(instruction, { media: [media], history })
  }
}
