// electron/services/ProviderManager.ts
//
// Single entry point for all AI work. Owns the SettingsStore, constructs the
// active provider from settings, rebuilds it when settings change, and exposes a
// uniform API (generate / stream / analyze media) to the IPC layer. This is the
// "business logic" seam that keeps providers decoupled from Electron plumbing.

import {
  AIProvider,
  AIError,
  ProviderId,
  ChatTurn,
  MediaPart,
  StreamCallbacks,
  ConnectionTestResult,
  GenerateOptions
} from "./types"
import { GeminiService } from "./GeminiService"
import { OpenAIService } from "./OpenAIService"
import { OllamaService } from "./OllamaService"
import { SettingsStore } from "./SettingsStore"
import { logger } from "./logger"

// Groq's vision-capable model, used to analyze screenshots when the active Groq
// chat model is text-only. Keeps vision on Groq (fast, generous free tier).
const GROQ_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct"

export class ProviderManager {
  private settings: SettingsStore
  private provider: AIProvider | null = null
  private buildError: AIError | null = null
  // Lazily-built provider used purely for image/vision requests when the active
  // chat model (e.g. text-only Groq llama-3.1-8b-instant) can't handle images.
  private visionProvider: AIProvider | null = null

  constructor(settings: SettingsStore) {
    this.settings = settings
    this.rebuild()
  }

  /** (Re)construct the active provider from current settings. */
  public rebuild(): void {
    const s = this.settings.getAll()
    this.buildError = null
    this.visionProvider = null
    try {
      switch (s.provider) {
        case "gemini": {
          const key = this.settings.resolveGeminiKey()
          this.provider = new GeminiService(key, s.model, s.systemPrompt)
          break
        }
        case "groq": {
          // Groq is OpenAI-compatible. Fixed base URL; Whisper turbo for audio.
          const key = this.settings.resolveGroqKey()
          this.provider = new OpenAIService(
            key,
            "https://api.groq.com/openai/v1",
            s.model,
            s.systemPrompt,
            "whisper-large-v3-turbo"
          )
          break
        }
        case "openai": {
          const key = this.settings.resolveOpenAiKey()
          this.provider = new OpenAIService(key, s.openaiBaseUrl, s.model, s.systemPrompt)
          break
        }
        case "ollama": {
          this.provider = new OllamaService(s.ollamaUrl, s.model, s.systemPrompt)
          break
        }
        default:
          throw new AIError("unknown", `Unknown provider: ${s.provider}`)
      }
      logger.info("ProviderManager", `Active provider: ${s.provider} (${s.model})`)
    } catch (err) {
      this.provider = null
      this.buildError = err instanceof AIError ? err : new AIError("unknown", String(err))
      logger.error("ProviderManager", "Failed to build provider:", this.buildError.message)
    }
  }

  /** Throw a friendly error if the provider could not be constructed. */
  private ensure(): AIProvider {
    if (!this.provider) {
      throw this.buildError ?? new AIError("unknown", "No AI provider configured.")
    }
    return this.provider
  }

  public getActive(): { provider: ProviderId; model: string; ready: boolean; error?: string } {
    const s = this.settings.getAll()
    return {
      provider: s.provider,
      model: s.model,
      ready: !!this.provider,
      error: this.buildError?.friendly()
    }
  }

  public async generate(prompt: string, opts?: GenerateOptions): Promise<string> {
    return this.ensure().generate(prompt, opts)
  }

  public async generateStream(
    prompt: string,
    callbacks: StreamCallbacks,
    opts?: GenerateOptions
  ): Promise<void> {
    if (!this.provider) {
      callbacks.onError(this.buildError ?? new AIError("unknown", "No AI provider configured."))
      return
    }
    return this.provider.generateStream(prompt, callbacks, opts)
  }

  /**
   * Pick a provider that can handle images. Many fast chat models (e.g. Groq's
   * llama-3.1-8b-instant) are text-only and reject image content, so we route
   * screenshots to a vision-capable model instead:
   *   - Groq  -> Groq's own Llama-4 vision model (no Gemini quota used)
   *   - OpenAI/Gemini/Ollama -> the active model (assumed multimodal, e.g.
   *     gpt-4o / gemini / llava); if all else fails, fall back to Gemini.
   */
  private resolveVisionProvider(): AIProvider {
    const active = this.ensure()
    // NOTE: use the configured provider id from settings, not active.id — the
    // Groq provider is an OpenAIService whose id is "openai".
    const providerId = this.settings.get("provider")

    if (providerId === "groq") {
      if (!this.visionProvider) {
        try {
          const key = this.settings.resolveGroqKey()
          this.visionProvider = new OpenAIService(
            key,
            "https://api.groq.com/openai/v1",
            GROQ_VISION_MODEL,
            this.settings.get("systemPrompt")
          )
        } catch (err) {
          logger.warn("ProviderManager", "groq vision unavailable:", (err as Error)?.message)
          this.visionProvider = null
        }
      }
      if (this.visionProvider) return this.visionProvider
    }

    // gemini / openai (gpt-4o) / ollama (llava) can use their active model.
    if (providerId !== "groq") return active

    // Groq vision couldn't be built — last resort: Gemini if a key exists.
    const geminiKey = this.settings.resolveGeminiKey()
    if (geminiKey) {
      try {
        return new GeminiService(geminiKey, "gemini-2.5-flash", this.settings.get("systemPrompt"))
      } catch {
        /* fall through */
      }
    }
    return active
  }

  /** Analyze an inline image/audio blob and return natural-language text. */
  public async analyzeMedia(
    instruction: string,
    media: MediaPart,
    history?: ChatTurn[]
  ): Promise<{ text: string; timestamp: number }> {
    const isImage = media.mimeType.startsWith("image/")
    const provider = isImage ? this.resolveVisionProvider() : this.ensure()
    if (isImage && provider !== this.provider) {
      logger.info("ProviderManager", `Routing image analysis to vision model (${provider.getModel()})`)
    }
    const text = await provider.generate(instruction, { media: [media], history })
    return { text, timestamp: Date.now() }
  }

  /** Transcribe audio to text using the active provider (if supported). */
  public async transcribe(base64: string, mimeType: string): Promise<string> {
    const provider = this.ensure()
    if (!provider.transcribe) {
      throw new AIError(
        "bad_request",
        "The current provider can't transcribe audio. Switch to Groq or Gemini in Settings."
      )
    }
    return provider.transcribe(base64, mimeType)
  }

  public async testConnection(): Promise<ConnectionTestResult> {
    if (!this.provider) {
      return { success: false, error: this.buildError?.friendly() ?? "No provider configured." }
    }
    return this.provider.testConnection()
  }

  public async listOllamaModels(): Promise<string[]> {
    const s = this.settings.getAll()
    const svc = new OllamaService(s.ollamaUrl, s.model)
    return svc.getModels()
  }

  public getSettings(): SettingsStore {
    return this.settings
  }
}
