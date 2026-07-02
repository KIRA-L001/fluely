// ipcHandlers.ts
//
// All renderer<->main IPC. Grouped into: window control, screenshots, AI chat
// (blocking + streaming), media analysis, settings, and screen-capture sources.

import { ipcMain, app, desktopCapturer, BrowserWindow } from "electron"
import { AppState } from "./main"
import { ChatTurn, MediaPart } from "./services/types"
import { logger } from "./services/logger"

// Active streaming requests, keyed by renderer-supplied requestId, so a stream
// can be cancelled independently.
const activeStreams = new Map<string, AbortController>()

export function initializeIpcHandlers(appState: AppState): void {
  const processing = appState.processingHelper

  // ---- Window / dimensions -------------------------------------------------
  ipcMain.handle(
    "update-content-dimensions",
    async (_e, { width, height }: { width: number; height: number }) => {
      if (width && height) appState.setWindowDimensions(width, height)
    }
  )
  ipcMain.handle("toggle-window", async () => appState.toggleMainWindow())
  ipcMain.handle("move-window-left", async () => appState.moveWindowLeft())
  ipcMain.handle("move-window-right", async () => appState.moveWindowRight())
  ipcMain.handle("move-window-up", async () => appState.moveWindowUp())
  ipcMain.handle("move-window-down", async () => appState.moveWindowDown())
  ipcMain.handle("center-and-show-window", async () => appState.centerAndShowWindow())
  ipcMain.handle("quit-app", () => app.quit())

  // ---- Screenshots ---------------------------------------------------------
  ipcMain.handle("delete-screenshot", async (_e, path: string) =>
    appState.deleteScreenshot(path)
  )
  ipcMain.handle("take-screenshot", async () => {
    try {
      const screenshotPath = await appState.takeScreenshot()
      const preview = await appState.getImagePreview(screenshotPath)
      return { path: screenshotPath, preview }
    } catch (error: any) {
      logger.error("ipc", "take-screenshot:", error?.message)
      throw error
    }
  })
  ipcMain.handle("get-screenshots", async () => {
    try {
      const queue =
        appState.getView() === "queue"
          ? appState.getScreenshotQueue()
          : appState.getExtraScreenshotQueue()
      return Promise.all(
        queue.map(async (path) => ({ path, preview: await appState.getImagePreview(path) }))
      )
    } catch (error: any) {
      logger.error("ipc", "get-screenshots:", error?.message)
      throw error
    }
  })
  ipcMain.handle("reset-queues", async () => {
    try {
      appState.clearQueues()
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  // ---- AI chat (blocking) --------------------------------------------------
  ipcMain.handle("chat", async (_e, prompt: string, history?: ChatTurn[]) => {
    try {
      return await processing.chat(prompt, history)
    } catch (error: any) {
      // Surface a friendly message; renderer shows it in the chat/toast.
      throw new Error(error?.friendly ? error.friendly() : error?.message)
    }
  })
  // Legacy channel name kept so nothing breaks if referenced elsewhere.
  ipcMain.handle("gemini-chat", async (_e, prompt: string, history?: ChatTurn[]) => {
    try {
      return await processing.chat(prompt, history)
    } catch (error: any) {
      throw new Error(error?.friendly ? error.friendly() : error?.message)
    }
  })

  // ---- AI chat (streaming) -------------------------------------------------
  // Renderer calls "chat-stream-start" with a requestId, then listens for
  // "chat-stream-chunk" / "chat-stream-done" / "chat-stream-error".
  ipcMain.handle(
    "chat-stream-start",
    async (
      event,
      payload: { requestId: string; prompt: string; history?: ChatTurn[]; media?: MediaPart[] }
    ) => {
      const { requestId, prompt, history, media } = payload
      const send = (channel: string, data: unknown) => {
        if (!event.sender.isDestroyed()) event.sender.send(channel, { requestId, data })
      }
      const controller = processing.streamChat(
        prompt,
        {
          onChunk: (delta) => send("chat-stream-chunk", delta),
          onStatus: (message) => send("chat-stream-status", message),
          onDone: (full) => {
            activeStreams.delete(requestId)
            send("chat-stream-done", full)
          },
          onError: (err: any) => {
            activeStreams.delete(requestId)
            send("chat-stream-error", err?.friendly ? err.friendly() : String(err?.message || err))
          }
        },
        history,
        media
      )
      activeStreams.set(requestId, controller)
      return { requestId }
    }
  )
  ipcMain.handle("chat-stream-cancel", async (_e, requestId: string) => {
    activeStreams.get(requestId)?.abort()
    activeStreams.delete(requestId)
    return { cancelled: true }
  })

  // ---- Media analysis ------------------------------------------------------
  ipcMain.handle(
    "analyze-audio-base64",
    async (_e, data: string, mimeType: string, history?: ChatTurn[]) => {
      try {
        return await processing.processAudioBase64(data, mimeType, history)
      } catch (error: any) {
        throw new Error(error?.friendly ? error.friendly() : error?.message)
      }
    }
  )
  ipcMain.handle("analyze-audio-file", async (_e, path: string) => {
    try {
      return await processing.processAudioFile(path)
    } catch (error: any) {
      throw new Error(error?.friendly ? error.friendly() : error?.message)
    }
  })
  ipcMain.handle("transcribe-audio", async (_e, data: string, mimeType: string) => {
    try {
      return await processing.getProviders().transcribe(data, mimeType)
    } catch (error: any) {
      throw new Error(error?.friendly ? error.friendly() : error?.message)
    }
  })

  ipcMain.handle("analyze-image-file", async (_e, path: string) => {
    try {
      return await processing.processImageFile(path)
    } catch (error: any) {
      throw new Error(error?.friendly ? error.friendly() : error?.message)
    }
  })
  ipcMain.handle(
    "analyze-image-base64",
    async (_e, data: string, mimeType: string, prompt?: string, history?: ChatTurn[]) => {
      try {
        return await processing.processImageBase64(data, mimeType, prompt, history)
      } catch (error: any) {
        throw new Error(error?.friendly ? error.friendly() : error?.message)
      }
    }
  )

  // ---- Settings ------------------------------------------------------------
  ipcMain.handle("get-settings", async () => processing.getSettingsStore().getAll())
  ipcMain.handle("update-settings", async (_e, patch: Record<string, unknown>) => {
    const updated = processing.updateSettings(patch)
    // Broadcast so all windows stay in sync (e.g. theme changes).
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.send("settings-changed", updated))
    return updated
  })
  ipcMain.handle("get-active-provider", async () => processing.getProviders().getActive())
  ipcMain.handle("test-connection", async () => processing.getProviders().testConnection())
  ipcMain.handle("list-ollama-models", async () => processing.getProviders().listOllamaModels())

  // ---- Back-compat provider config (maps onto settings) --------------------
  ipcMain.handle("get-current-llm-config", async () => {
    const a = processing.getProviders().getActive()
    return { provider: a.provider, model: a.model, isOllama: a.provider === "ollama" }
  })
  ipcMain.handle("switch-to-gemini", async (_e, apiKey?: string) => {
    processing.updateSettings({ provider: "gemini", ...(apiKey ? { geminiApiKey: apiKey } : {}) })
    return { success: true }
  })
  ipcMain.handle("switch-to-ollama", async (_e, model?: string, url?: string) => {
    processing.updateSettings({
      provider: "ollama",
      ...(model ? { model } : {}),
      ...(url ? { ollamaUrl: url } : {})
    })
    return { success: true }
  })
  ipcMain.handle("get-available-ollama-models", async () =>
    processing.getProviders().listOllamaModels()
  )
  ipcMain.handle("test-llm-connection", async () => processing.getProviders().testConnection())

  // ---- Screen capture sources (for getDisplayMedia picker) -----------------
  ipcMain.handle("get-capture-sources", async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ["screen", "window"],
        thumbnailSize: { width: 320, height: 200 }
      })
      return sources.map((s) => ({
        id: s.id,
        name: s.name,
        thumbnail: s.thumbnail.toDataURL()
      }))
    } catch (error: any) {
      logger.error("ipc", "get-capture-sources:", error?.message)
      return []
    }
  })

  // ---- Logs ----------------------------------------------------------------
  ipcMain.handle("get-log-path", async () => logger.getFilePath())
}
