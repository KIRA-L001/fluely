// ProcessingHelper.ts
//
// Bridges Electron app state and the AI service layer. Owns the SettingsStore and
// ProviderManager and turns screenshot/audio/image inputs into AI results. All
// provider-specific logic lives in electron/services/*.

import { AppState } from "./main"
import { SettingsStore } from "./services/SettingsStore"
import { ProviderManager } from "./services/ProviderManager"
import { ChatTurn, MediaPart, StreamCallbacks, GenerateOptions } from "./services/types"
import { logger } from "./services/logger"
import dotenv from "dotenv"
import fs from "node:fs"

dotenv.config()

export class ProcessingHelper {
  private appState: AppState
  private settings: SettingsStore
  private providers: ProviderManager
  private currentAbort: AbortController | null = null

  constructor(appState: AppState) {
    this.appState = appState
    this.settings = new SettingsStore()

    // Honour legacy env-based Ollama opt-in on first run (back-compat with README).
    if (process.env.USE_OLLAMA === "true" && this.settings.get("provider") === "gemini") {
      this.settings.update({
        provider: "ollama",
        model: process.env.OLLAMA_MODEL || "llama3.2",
        ollamaUrl: process.env.OLLAMA_URL || "http://localhost:11434"
      })
    }

    this.providers = new ProviderManager(this.settings)
    logger.info("ProcessingHelper", "Initialized")
  }

  public getSettingsStore(): SettingsStore {
    return this.settings
  }

  public getProviders(): ProviderManager {
    return this.providers
  }

  /** Apply a settings patch and rebuild the active provider. */
  public updateSettings(patch: Record<string, unknown>) {
    const updated = this.settings.update(patch)
    this.providers.rebuild()
    return updated
  }

  // ---- Chat -----------------------------------------------------------------

  public async chat(prompt: string, history?: ChatTurn[]): Promise<string> {
    return this.providers.generate(prompt, { history })
  }

  /**
   * Stream a chat response. Chunks are pushed to the renderer via the provided
   * callbacks (wired to webContents in ipcHandlers). Returns an abort handle.
   */
  public streamChat(
    prompt: string,
    callbacks: StreamCallbacks,
    history?: ChatTurn[],
    media?: MediaPart[]
  ): AbortController {
    const controller = new AbortController()
    const opts: GenerateOptions = { history, media, signal: controller.signal }
    this.providers.generateStream(prompt, callbacks, opts)
    return controller
  }

  // ---- Media analysis -------------------------------------------------------

  public async processAudioBase64(data: string, mimeType: string, history?: ChatTurn[]) {
    // This audio is captured system/loopback audio — typically the other
    // person speaking in a meeting or interview. Transcribe it, then answer.
    const instruction =
      "This is audio captured from a meeting/interview (the other person speaking). " +
      "First, transcribe what was said. Then, if it contains a question or request, " +
      "give a clear, concise, well-structured answer the listener can use to respond. " +
      "Format the answer in Markdown. If it's just conversation, briefly summarize it."
    return this.providers.analyzeMedia(instruction, { data, mimeType }, history)
  }

  public async processAudioFile(filePath: string, history?: ChatTurn[]) {
    const buf = await fs.promises.readFile(filePath)
    const mimeType = filePath.endsWith(".wav") ? "audio/wav" : "audio/mp3"
    return this.processAudioBase64(buf.toString("base64"), mimeType, history)
  }

  public async processImageFile(imagePath: string, history?: ChatTurn[]) {
    const buf = await fs.promises.readFile(imagePath)
    const instruction =
      "Describe what's in this screenshot and, if it contains a question, problem, error, or task, answer it concisely and suggest next steps. Use Markdown."
    return this.providers.analyzeMedia(
      instruction,
      { data: buf.toString("base64"), mimeType: "image/png" },
      history
    )
  }

  public async processImageBase64(data: string, mimeType: string, prompt?: string, history?: ChatTurn[]) {
    const instruction =
      prompt ||
      "Analyze this captured screen. Summarize what's shown and, if relevant, answer any visible question or task. Use Markdown."
    return this.providers.analyzeMedia(instruction, { data, mimeType }, history)
  }

  // ---- Global-shortcut screenshot flow (kept from original) -----------------

  public async processScreenshots(): Promise<void> {
    const mainWindow = this.appState.getMainWindow()
    if (!mainWindow) return

    const queue = this.appState.getScreenshotHelper().getScreenshotQueue()
    if (queue.length === 0) {
      mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.NO_SCREENSHOTS)
      return
    }

    const lastPath = queue[queue.length - 1]
    mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.INITIAL_START)
    this.currentAbort = new AbortController()
    try {
      const isAudio = lastPath.endsWith(".mp3") || lastPath.endsWith(".wav")
      const result = isAudio
        ? await this.processAudioFile(lastPath)
        : await this.processImageFile(lastPath)
      mainWindow.webContents.send(this.appState.PROCESSING_EVENTS.PROBLEM_EXTRACTED, result)
      this.appState.setProblemInfo({ problem_statement: result.text })
    } catch (error: any) {
      logger.error("ProcessingHelper", "processScreenshots error:", error?.message)
      mainWindow.webContents.send(
        this.appState.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR,
        error?.friendly ? error.friendly() : error?.message
      )
    } finally {
      this.currentAbort = null
    }
  }

  public cancelOngoingRequests(): void {
    this.currentAbort?.abort()
    this.currentAbort = null
  }
}
