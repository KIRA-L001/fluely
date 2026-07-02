// electron/services/types.ts
//
// Shared types for the main-process AI service layer. Kept dependency-free so it
// can be imported by both the service implementations and the IPC handlers.

export type ProviderId = "gemini" | "groq" | "openai" | "ollama"

export type ThemeMode = "dark" | "light" | "system"

/** Persisted, user-configurable application settings. */
export interface AppSettings {
  provider: ProviderId
  /** Model id for the active provider, e.g. "gemini-2.5-flash". */
  model: string
  /** Google Gemini API key (falls back to GEMINI_API_KEY env). */
  geminiApiKey: string
  /** Groq API key (falls back to GROQ_API_KEY env). */
  groqApiKey: string
  /** OpenAI-compatible API key. */
  openaiApiKey: string
  /** OpenAI-compatible base URL (allows Groq, OpenRouter, local servers, ...). */
  openaiBaseUrl: string
  /** Ollama server URL. */
  ollamaUrl: string
  /** Auto screen-capture interval in seconds (0 = disabled). */
  captureIntervalSec: number
  /** UI theme. */
  theme: ThemeMode
  /** System prompt prepended to conversations. */
  systemPrompt: string
}

/** A single chat turn passed to a provider for context. */
export interface ChatTurn {
  role: "user" | "assistant"
  content: string
}

/** Inline binary part (image/audio) for multimodal requests. */
export interface MediaPart {
  data: string // base64 (no data: prefix)
  mimeType: string
}

export interface GenerateOptions {
  /** Prior conversation turns for context (most recent last). */
  history?: ChatTurn[]
  /** Inline images/audio to attach to the latest user message. */
  media?: MediaPart[]
  /** Abort signal to cancel the request. */
  signal?: AbortSignal
}

/** Callbacks used while streaming a response. */
export interface StreamCallbacks {
  onChunk: (delta: string) => void
  onDone: (full: string) => void
  onError: (err: Error) => void
  /** Transient status updates (e.g. "Rate limited — retrying in 26s…"). */
  onStatus?: (message: string) => void
}

/** Result of a connection test. */
export interface ConnectionTestResult {
  success: boolean
  error?: string
}

/** Common interface every provider implements. */
export interface AIProvider {
  readonly id: ProviderId
  getModel(): string
  setModel(model: string): void
  /** Non-streaming generation. */
  generate(prompt: string, opts?: GenerateOptions): Promise<string>
  /** Streaming generation. Resolves when the stream completes. */
  generateStream(
    prompt: string,
    callbacks: StreamCallbacks,
    opts?: GenerateOptions
  ): Promise<void>
  testConnection(): Promise<ConnectionTestResult>
  /** Transcribe audio to text (verbatim). Optional — not all providers support it. */
  transcribe?(base64: string, mimeType: string): Promise<string>
}

/** Machine-readable error categories surfaced to the UI. */
export type AIErrorKind =
  | "rate_limit"
  | "invalid_key"
  | "timeout"
  | "network"
  | "quota"
  | "bad_request"
  | "unknown"

export class AIError extends Error {
  public kind: AIErrorKind
  public retryable: boolean
  public retryAfterMs?: number

  constructor(kind: AIErrorKind, message: string, retryable = false, retryAfterMs?: number) {
    super(message)
    this.name = "AIError"
    this.kind = kind
    this.retryable = retryable
    this.retryAfterMs = retryAfterMs
  }

  /** User-friendly, non-technical message for display in the UI. */
  public friendly(): string {
    switch (this.kind) {
      case "rate_limit": {
        const secs = this.retryAfterMs ? Math.ceil(this.retryAfterMs / 1000) : undefined
        return (
          `Gemini free-tier rate limit hit${secs ? ` — try again in ~${secs}s` : ""}. ` +
          "The free tier allows only a handful of requests per minute. " +
          "Wait a moment, or switch to Ollama (local, unlimited) or an OpenAI key in Settings."
        )
      }
      case "quota":
        return "Your API quota for this model is exhausted on the free tier. Open Settings and switch to another model or provider (Ollama runs fully local with no quota)."
      case "invalid_key":
        return "The API key is missing or invalid. Add a valid key in Settings."
      case "timeout":
        return "The request timed out. Check your connection and try again."
      case "network":
        return "Network error — could not reach the AI service. Check your internet connection."
      case "bad_request":
        return `The request was rejected: ${this.message}`
      default:
        return this.message || "An unexpected error occurred."
    }
  }
}
