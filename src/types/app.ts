// Domain types shared across the renderer (stores + components).

export type MessageRole = "user" | "assistant"

export interface ChatMessage {
  id: string
  role: MessageRole
  content: string
  createdAt: number
  /** True while an assistant message is still streaming. */
  streaming?: boolean
  /** Optional error flag for failed turns. */
  error?: boolean
  /** Optional attached image preview (data URL) for multimodal turns. */
  imagePreview?: string
}

export interface CaptureShot {
  id: string
  /** data URL (image/png) preview. */
  dataUrl: string
  /** base64 (no prefix) for sending to the model. */
  base64: string
  mimeType: string
  createdAt: number
  /** Extracted OCR text, if run. */
  ocrText?: string
  source?: string
}

export interface TranscriptEntry {
  id: string
  text: string
  createdAt: number
  /** Duration of the recording in ms. */
  durationMs?: number
}

export type RecorderState = "idle" | "recording" | "processing"

export interface SessionExport {
  version: 1
  exportedAt: number
  messages: ChatMessage[]
  transcripts: TranscriptEntry[]
}
