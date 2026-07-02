// Renderer-facing type contract for window.electronAPI. Kept in sync with
// electron/preload.ts by hand (the two run under different tsconfigs).

export type ChatTurn = { role: "user" | "assistant"; content: string }
export type MediaPart = { data: string; mimeType: string }

export type ProviderId = "gemini" | "groq" | "openai" | "ollama"
export type ThemeMode = "dark" | "light" | "system"

export interface AppSettings {
  provider: ProviderId
  model: string
  geminiApiKey: string
  groqApiKey: string
  openaiApiKey: string
  openaiBaseUrl: string
  ollamaUrl: string
  captureIntervalSec: number
  theme: ThemeMode
  systemPrompt: string
}

export interface ActiveProvider {
  provider: ProviderId
  model: string
  ready: boolean
  error?: string
}

export interface CaptureSource {
  id: string
  name: string
  thumbnail: string
}

export interface StreamHandle {
  cancel: () => void
}

export interface ElectronAPI {
  // Window
  updateContentDimensions: (d: { width: number; height: number }) => Promise<void>
  toggleWindow: () => Promise<void>
  moveWindowLeft: () => Promise<void>
  moveWindowRight: () => Promise<void>
  moveWindowUp: () => Promise<void>
  moveWindowDown: () => Promise<void>
  centerAndShowWindow: () => Promise<void>
  quitApp: () => Promise<void>

  // Screenshots
  takeScreenshot: () => Promise<{ path: string; preview: string }>
  getScreenshots: () => Promise<Array<{ path: string; preview: string }>>
  deleteScreenshot: (path: string) => Promise<{ success: boolean; error?: string }>
  resetQueues: () => Promise<{ success: boolean; error?: string }>

  // AI chat
  chat: (prompt: string, history?: ChatTurn[]) => Promise<string>
  chatStream: (
    payload: { prompt: string; history?: ChatTurn[]; media?: MediaPart[] },
    handlers: {
      onChunk: (delta: string) => void
      onDone: (full: string) => void
      onError: (message: string) => void
      onStatus?: (message: string) => void
    }
  ) => StreamHandle

  // Media analysis
  analyzeAudioFromBase64: (
    data: string,
    mimeType: string,
    history?: ChatTurn[]
  ) => Promise<{ text: string; timestamp: number }>
  analyzeAudioFile: (path: string) => Promise<{ text: string; timestamp: number }>
  transcribeAudio: (data: string, mimeType: string) => Promise<string>
  analyzeImageFile: (path: string) => Promise<{ text: string; timestamp: number }>
  analyzeImageFromBase64: (
    data: string,
    mimeType: string,
    prompt?: string,
    history?: ChatTurn[]
  ) => Promise<{ text: string; timestamp: number }>

  // Settings
  getSettings: () => Promise<AppSettings>
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>
  getActiveProvider: () => Promise<ActiveProvider>
  testConnection: () => Promise<{ success: boolean; error?: string }>
  listOllamaModels: () => Promise<string[]>
  onSettingsChanged: (cb: (settings: AppSettings) => void) => () => void

  // Screen capture
  getCaptureSources: () => Promise<CaptureSource[]>

  // Logs
  getLogPath: () => Promise<string | null>

  // Legacy
  getCurrentLlmConfig: () => Promise<{ provider: ProviderId; model: string; isOllama: boolean }>
  getAvailableOllamaModels: () => Promise<string[]>
  switchToOllama: (model?: string, url?: string) => Promise<{ success: boolean; error?: string }>
  switchToGemini: (apiKey?: string) => Promise<{ success: boolean; error?: string }>
  testLlmConnection: () => Promise<{ success: boolean; error?: string }>

  // Legacy events
  onScreenshotTaken: (cb: (data: { path: string; preview: string }) => void) => () => void
  onResetView: (cb: () => void) => () => void
  onSolutionStart: (cb: () => void) => () => void
  onProblemExtracted: (cb: (data: any) => void) => () => void
  onSolutionError: (cb: (error: string) => void) => () => void
  onProcessingNoScreenshots: (cb: () => void) => () => void

  invoke: (channel: string, ...args: any[]) => Promise<any>
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
