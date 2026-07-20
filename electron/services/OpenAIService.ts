// electron/services/OpenAIService.ts
//
// OpenAI-compatible provider. Works with the OpenAI API and any compatible
// endpoint (Groq, OpenRouter, LM Studio, llama.cpp server, ...) by pointing the
// base URL at the desired server. Uses the Chat Completions API with SSE
// streaming. Note: image/audio parts are only sent when the model is multimodal;
// otherwise media is ignored gracefully.

import {
  AIProvider,
  AIError,
  ConnectionTestResult,
  GenerateOptions,
  StreamCallbacks,
  ChatTurn,
  MediaPart
} from "./types"
import { logger } from "./logger"

const DEFAULT_TIMEOUT_MS = 60_000
const MAX_RETRIES = 3

interface OpenAIMessage {
  role: "system" | "user" | "assistant"
  content:
    | string
    | Array<
        | { type: "text"; text: string }
        | { type: "image_url"; image_url: { url: string } }
      >
}

export class OpenAIService implements AIProvider {
  public readonly id = "openai" as const

  constructor(
    private apiKey: string,
    private baseUrl: string,
    private modelName: string,
    private systemPrompt = "",
    // Whisper-style model for /audio/transcriptions (Groq + OpenAI support this).
    private transcriptionModel = "whisper-large-v3-turbo"
  ) {
    if (!apiKey) throw new AIError("invalid_key", "No OpenAI-compatible API key provided.")
    this.baseUrl = baseUrl.replace(/\/$/, "")
    logger.info("OpenAIService", `Initialized (${this.baseUrl}) model ${modelName}`)
  }

  /**
   * Transcribe an inline audio clip via the /audio/transcriptions endpoint.
   * Chat Completions can't accept audio, so we transcribe first (very fast on
   * Groq's Whisper) and fold the text into the prompt.
   */
  /** Public transcription entry point (used for live/continuous listening). */
  public transcribe(base64: string, mimeType: string): Promise<string> {
    return this.transcribeAudio(base64, mimeType)
  }

  private async transcribeAudio(base64: string, mimeType: string): Promise<string> {
    const buf = Buffer.from(base64, "base64")
    const ext = mimeType.includes("wav") ? "wav" : mimeType.includes("mp3") ? "mp3" : "webm"
    const form = new FormData()
    form.append("file", new Blob([buf], { type: mimeType }), `audio.${ext}`)
    form.append("model", this.transcriptionModel)
    const res = await fetch(`${this.baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: form
    })
    if (!res.ok) throw this.classify(new Error(await res.text()), res.status)
    const json = (await res.json()) as any
    return (json.text || "").trim()
  }

  /**
   * If audio media is present, transcribe it and fold the transcript into the
   * prompt, then strip audio from the media list (images are left intact).
   */
  private async foldAudio(
    prompt: string,
    opts?: GenerateOptions
  ): Promise<{ prompt: string; opts?: GenerateOptions }> {
    const audio = (opts?.media ?? []).filter((m) => m.mimeType.startsWith("audio/"))
    if (!audio.length) return { prompt, opts }
    const transcripts = await Promise.all(audio.map((a) => this.transcribeAudio(a.data, a.mimeType)))
    const joined = transcripts.filter(Boolean).join("\n")
    const newPrompt = joined ? `${prompt}\n\nTranscribed audio:\n"""${joined}"""` : prompt
    const media = (opts?.media ?? []).filter((m) => !m.mimeType.startsWith("audio/"))
    return { prompt: newPrompt, opts: { ...opts, media } }
  }

  public getModel(): string {
    return this.modelName
  }
  public setModel(model: string): void {
    this.modelName = model
  }

  private classify(err: unknown, status?: number): AIError {
    if (err instanceof AIError) return err
    const message = (err as Error)?.message || String(err)
    const lower = message.toLowerCase()
    if (status === 429) return new AIError("rate_limit", message, true, 2_000)
    if (status === 401 || status === 403) return new AIError("invalid_key", message, false)
    if (status === 400) return new AIError("bad_request", message, false)
    if (status && status >= 500) return new AIError("network", message, true, 1_500)
    if ((err as Error)?.name === "AbortError") return new AIError("timeout", message, false)
    if (lower.includes("fetch failed") || lower.includes("network"))
      return new AIError("network", message, true, 1_500)
    return new AIError("unknown", message, false)
  }

  private buildMessages(prompt: string, opts?: GenerateOptions): OpenAIMessage[] {
    const messages: OpenAIMessage[] = []
    if (this.systemPrompt) messages.push({ role: "system", content: this.systemPrompt })
    for (const turn of opts?.history ?? []) {
      messages.push({ role: turn.role, content: turn.content })
    }
    // Attach images as multimodal content parts when present.
    const images = (opts?.media ?? []).filter((m) => m.mimeType.startsWith("image/"))
    if (images.length) {
      messages.push({
        role: "user",
        content: [
          { type: "text", text: prompt },
          ...images.map((m: MediaPart) => ({
            type: "image_url" as const,
            image_url: { url: `data:${m.mimeType};base64,${m.data}` }
          }))
        ]
      })
    } else {
      messages.push({ role: "user", content: prompt })
    }
    return messages
  }

  private async request(body: object, signal: AbortSignal): Promise<Response> {
    // gpt-oss models are reasoning models: without this they spend seconds
    // "thinking" before the first answer token. Low effort keeps replies snappy.
    if (this.modelName.includes("gpt-oss")) body = { ...body, reasoning_effort: "low" }
    return fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`
      },
      body: JSON.stringify(body),
      signal
    })
  }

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

  private async withRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
    let lastErr: AIError | undefined
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        return await fn()
      } catch (raw) {
        const err = raw instanceof AIError ? raw : this.classify(raw)
        lastErr = err
        if (!err.retryable || attempt === MAX_RETRIES) throw err
        const delay = Math.min((err.retryAfterMs ?? 1000 * 2 ** attempt) + Math.random() * 300, 20_000)
        logger.warn("OpenAIService", `${label} retry ${attempt + 1} in ${Math.round(delay)}ms`)
        await new Promise((r) => setTimeout(r, delay))
      }
    }
    throw lastErr ?? new AIError("unknown", "Retry loop exhausted")
  }

  public async generate(prompt: string, opts?: GenerateOptions): Promise<string> {
    const folded = await this.foldAudio(prompt, opts)
    prompt = folded.prompt
    opts = folded.opts
    return this.withRetry(async () => {
      const { signal, cleanup } = this.makeSignal(opts?.signal)
      try {
        const res = await this.request(
          { model: this.modelName, messages: this.buildMessages(prompt, opts), stream: false },
          signal
        )
        if (!res.ok) throw this.classify(new Error(await res.text()), res.status)
        const json = (await res.json()) as any
        return json.choices?.[0]?.message?.content ?? ""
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
      // Transcribe any audio up front (fast on Groq) before streaming the answer.
      const folded = await this.foldAudio(prompt, opts)
      prompt = folded.prompt
      opts = folded.opts
      await this.withRetry(async () => {
        const { signal, cleanup } = this.makeSignal(opts?.signal)
        let full = ""
        try {
          const res = await this.request(
            { model: this.modelName, messages: this.buildMessages(prompt, opts), stream: true },
            signal
          )
          if (!res.ok || !res.body) throw this.classify(new Error(await res.text()), res.status)

          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ""
          // Parse the SSE stream: lines beginning with "data: ".
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split("\n")
            buffer = lines.pop() ?? ""
            for (const line of lines) {
              const trimmed = line.trim()
              if (!trimmed.startsWith("data:")) continue
              const payload = trimmed.slice(5).trim()
              if (payload === "[DONE]") continue
              try {
                const json = JSON.parse(payload)
                const delta = json.choices?.[0]?.delta?.content
                if (delta) {
                  full += delta
                  callbacks.onChunk(delta)
                }
              } catch {
                /* ignore keep-alive / partial lines */
              }
            }
          }
          callbacks.onDone(full)
        } finally {
          cleanup()
        }
      }, "generateStream")
    } catch (err) {
      callbacks.onError(err instanceof AIError ? err : this.classify(err))
    }
  }

  public async testConnection(): Promise<ConnectionTestResult> {
    try {
      const text = await this.generate("Reply with the single word: OK")
      return { success: !!text }
    } catch (err) {
      const e = err instanceof AIError ? err : this.classify(err)
      return { success: false, error: e.friendly() }
    }
  }
}
