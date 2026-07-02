// preload.ts
//
// Secure bridge between renderer and main. Exposes a typed `window.electronAPI`.
// Streaming chat is modelled as start + event subscriptions so the renderer can
// render tokens as they arrive.

import { contextBridge, ipcRenderer, IpcRendererEvent } from "electron"

export type ChatTurn = { role: "user" | "assistant"; content: string }
export type MediaPart = { data: string; mimeType: string }

// Legacy processing events kept for the screenshot->LLM flow.
export const PROCESSING_EVENTS = {
  UNAUTHORIZED: "procesing-unauthorized",
  NO_SCREENSHOTS: "processing-no-screenshots",
  INITIAL_START: "initial-start",
  PROBLEM_EXTRACTED: "problem-extracted",
  SOLUTION_SUCCESS: "solution-success",
  INITIAL_SOLUTION_ERROR: "solution-error",
  DEBUG_START: "debug-start",
  DEBUG_SUCCESS: "debug-success",
  DEBUG_ERROR: "debug-error"
} as const

/** Helper to register a listener that filters by requestId and returns cleanup. */
function onStreamEvent(
  channel: string,
  requestId: string,
  cb: (data: any) => void
): () => void {
  const listener = (_e: IpcRendererEvent, payload: { requestId: string; data: any }) => {
    if (payload?.requestId === requestId) cb(payload.data)
  }
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  // Window
  updateContentDimensions: (d: { width: number; height: number }) =>
    ipcRenderer.invoke("update-content-dimensions", d),
  toggleWindow: () => ipcRenderer.invoke("toggle-window"),
  moveWindowLeft: () => ipcRenderer.invoke("move-window-left"),
  moveWindowRight: () => ipcRenderer.invoke("move-window-right"),
  moveWindowUp: () => ipcRenderer.invoke("move-window-up"),
  moveWindowDown: () => ipcRenderer.invoke("move-window-down"),
  centerAndShowWindow: () => ipcRenderer.invoke("center-and-show-window"),
  quitApp: () => ipcRenderer.invoke("quit-app"),

  // Screenshots
  takeScreenshot: () => ipcRenderer.invoke("take-screenshot"),
  getScreenshots: () => ipcRenderer.invoke("get-screenshots"),
  deleteScreenshot: (path: string) => ipcRenderer.invoke("delete-screenshot", path),
  resetQueues: () => ipcRenderer.invoke("reset-queues"),

  // AI chat (blocking)
  chat: (prompt: string, history?: ChatTurn[]) => ipcRenderer.invoke("chat", prompt, history),

  // AI chat (streaming). Returns { cancel } and wires callbacks.
  chatStream: (
    payload: { prompt: string; history?: ChatTurn[]; media?: MediaPart[] },
    handlers: {
      onChunk: (delta: string) => void
      onDone: (full: string) => void
      onError: (message: string) => void
      onStatus?: (message: string) => void
    }
  ) => {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2)}`
    const offChunk = onStreamEvent("chat-stream-chunk", requestId, handlers.onChunk)
    const offStatus = onStreamEvent("chat-stream-status", requestId, (msg) =>
      handlers.onStatus?.(msg)
    )
    const offDone = onStreamEvent("chat-stream-done", requestId, (full) => {
      cleanup()
      handlers.onDone(full)
    })
    const offError = onStreamEvent("chat-stream-error", requestId, (msg) => {
      cleanup()
      handlers.onError(msg)
    })
    const cleanup = () => {
      offChunk()
      offStatus()
      offDone()
      offError()
    }
    ipcRenderer.invoke("chat-stream-start", { requestId, ...payload })
    return {
      cancel: () => {
        ipcRenderer.invoke("chat-stream-cancel", requestId)
        cleanup()
      }
    }
  },

  // Media analysis
  analyzeAudioFromBase64: (data: string, mimeType: string, history?: ChatTurn[]) =>
    ipcRenderer.invoke("analyze-audio-base64", data, mimeType, history),
  analyzeAudioFile: (path: string) => ipcRenderer.invoke("analyze-audio-file", path),
  transcribeAudio: (data: string, mimeType: string) =>
    ipcRenderer.invoke("transcribe-audio", data, mimeType),
  analyzeImageFile: (path: string) => ipcRenderer.invoke("analyze-image-file", path),
  analyzeImageFromBase64: (
    data: string,
    mimeType: string,
    prompt?: string,
    history?: ChatTurn[]
  ) => ipcRenderer.invoke("analyze-image-base64", data, mimeType, prompt, history),

  // Settings
  getSettings: () => ipcRenderer.invoke("get-settings"),
  updateSettings: (patch: Record<string, unknown>) =>
    ipcRenderer.invoke("update-settings", patch),
  getActiveProvider: () => ipcRenderer.invoke("get-active-provider"),
  testConnection: () => ipcRenderer.invoke("test-connection"),
  listOllamaModels: () => ipcRenderer.invoke("list-ollama-models"),
  onSettingsChanged: (cb: (settings: any) => void) => {
    const l = (_e: IpcRendererEvent, s: any) => cb(s)
    ipcRenderer.on("settings-changed", l)
    return () => ipcRenderer.removeListener("settings-changed", l)
  },

  // Screen capture
  getCaptureSources: () => ipcRenderer.invoke("get-capture-sources"),

  // Logs
  getLogPath: () => ipcRenderer.invoke("get-log-path"),

  // Legacy provider config (back-compat)
  getCurrentLlmConfig: () => ipcRenderer.invoke("get-current-llm-config"),
  getAvailableOllamaModels: () => ipcRenderer.invoke("get-available-ollama-models"),
  switchToOllama: (model?: string, url?: string) =>
    ipcRenderer.invoke("switch-to-ollama", model, url),
  switchToGemini: (apiKey?: string) => ipcRenderer.invoke("switch-to-gemini", apiKey),
  testLlmConnection: () => ipcRenderer.invoke("test-llm-connection"),

  // Legacy event subscriptions (screenshot flow)
  onScreenshotTaken: (cb: (data: { path: string; preview: string }) => void) => {
    const l = (_e: IpcRendererEvent, data: any) => cb(data)
    ipcRenderer.on("screenshot-taken", l)
    return () => ipcRenderer.removeListener("screenshot-taken", l)
  },
  onResetView: (cb: () => void) => {
    const l = () => cb()
    ipcRenderer.on("reset-view", l)
    return () => ipcRenderer.removeListener("reset-view", l)
  },
  onSolutionStart: (cb: () => void) => {
    const l = () => cb()
    ipcRenderer.on(PROCESSING_EVENTS.INITIAL_START, l)
    return () => ipcRenderer.removeListener(PROCESSING_EVENTS.INITIAL_START, l)
  },
  onProblemExtracted: (cb: (data: any) => void) => {
    const l = (_e: IpcRendererEvent, data: any) => cb(data)
    ipcRenderer.on(PROCESSING_EVENTS.PROBLEM_EXTRACTED, l)
    return () => ipcRenderer.removeListener(PROCESSING_EVENTS.PROBLEM_EXTRACTED, l)
  },
  onSolutionError: (cb: (error: string) => void) => {
    const l = (_e: IpcRendererEvent, error: string) => cb(error)
    ipcRenderer.on(PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, l)
    return () => ipcRenderer.removeListener(PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, l)
  },
  onProcessingNoScreenshots: (cb: () => void) => {
    const l = () => cb()
    ipcRenderer.on(PROCESSING_EVENTS.NO_SCREENSHOTS, l)
    return () => ipcRenderer.removeListener(PROCESSING_EVENTS.NO_SCREENSHOTS, l)
  },

  // Generic escape hatch
  invoke: (channel: string, ...args: any[]) => ipcRenderer.invoke(channel, ...args)
}

export type ElectronAPI = typeof api

contextBridge.exposeInMainWorld("electronAPI", api)
