// electron/services/OllamaService.ts
//
// Local Ollama provider for fully-private, offline use. Supports streaming via
// Ollama's NDJSON /api/chat endpoint and image input for multimodal models
// (llava, etc.). Preserves the original app's Ollama capability.

import {
  AIProvider,
  AIError,
  ConnectionTestResult,
  GenerateOptions,
  StreamCallbacks
} from "./types"
import { logger } from "./logger"

interface OllamaChatMessage {
  role: "system" | "user" | "assistant"
  content: string
  images?: string[] // base64, no data prefix
}

export class OllamaService implements AIProvider {
  public readonly id = "ollama" as const

  constructor(
    private baseUrl: string,
    private modelName: string,
    private systemPrompt = ""
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, "")
    logger.info("OllamaService", `Initialized (${this.baseUrl}) model ${modelName}`)
  }

  public getModel(): string {
    return this.modelName
  }
  public setModel(model: string): void {
    this.modelName = model
  }

  private classify(err: unknown): AIError {
    const message = (err as Error)?.message || String(err)
    if ((err as Error)?.name === "AbortError") return new AIError("timeout", message, false)
    return new AIError(
      "network",
      `${message} — is Ollama running at ${this.baseUrl}? (ollama serve)`,
      false
    )
  }

  private buildMessages(prompt: string, opts?: GenerateOptions): OllamaChatMessage[] {
    const messages: OllamaChatMessage[] = []
    if (this.systemPrompt) messages.push({ role: "system", content: this.systemPrompt })
    for (const turn of opts?.history ?? []) messages.push({ role: turn.role, content: turn.content })
    const images = (opts?.media ?? [])
      .filter((m) => m.mimeType.startsWith("image/"))
      .map((m) => m.data)
    messages.push({ role: "user", content: prompt, images: images.length ? images : undefined })
    return messages
  }

  public async generate(prompt: string, opts?: GenerateOptions): Promise<string> {
    try {
      const res = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.modelName,
          messages: this.buildMessages(prompt, opts),
          stream: false
        }),
        signal: opts?.signal
      })
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
      const json = (await res.json()) as any
      return json.message?.content ?? ""
    } catch (err) {
      throw this.classify(err)
    }
  }

  public async generateStream(
    prompt: string,
    callbacks: StreamCallbacks,
    opts?: GenerateOptions
  ): Promise<void> {
    try {
      const res = await fetch(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.modelName,
          messages: this.buildMessages(prompt, opts),
          stream: true
        }),
        signal: opts?.signal
      })
      if (!res.ok || !res.body) throw new Error(`${res.status} ${res.statusText}`)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let full = ""
      // Ollama streams newline-delimited JSON objects.
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) {
          if (!line.trim()) continue
          try {
            const json = JSON.parse(line)
            const delta = json.message?.content
            if (delta) {
              full += delta
              callbacks.onChunk(delta)
            }
          } catch {
            /* ignore partial line */
          }
        }
      }
      callbacks.onDone(full)
    } catch (err) {
      callbacks.onError(this.classify(err))
    }
  }

  public async getModels(): Promise<string[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`)
      if (!res.ok) return []
      const data = (await res.json()) as any
      return data.models?.map((m: any) => m.name) ?? []
    } catch {
      return []
    }
  }

  public async testConnection(): Promise<ConnectionTestResult> {
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`)
      if (!res.ok) return { success: false, error: `Ollama returned ${res.status}` }
      return { success: true }
    } catch (err) {
      return { success: false, error: this.classify(err).friendly() }
    }
  }
}
