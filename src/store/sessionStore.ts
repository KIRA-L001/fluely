// src/store/sessionStore.ts
//
// Session export/import. Serializes chat + transcript history to a JSON file the
// user can download and re-import later. Uses the browser download/upload flow
// (no extra IPC needed).

import { SessionExport } from "../types/app"
import { useChatStore } from "./chatStore"
import { useTranscriptStore } from "./transcriptStore"
import { logger } from "../lib/logger"

export function exportSession(): void {
  const data: SessionExport = {
    version: 1,
    exportedAt: Date.now(),
    messages: useChatStore.getState().messages,
    transcripts: useTranscriptStore.getState().entries
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  a.download = `cluely-session-${stamp}.json`
  a.click()
  URL.revokeObjectURL(url)
  logger.info("session", "Exported session")
}

export async function importSessionFromFile(file: File): Promise<void> {
  const text = await file.text()
  const data = JSON.parse(text) as SessionExport
  if (data.version !== 1 || !Array.isArray(data.messages)) {
    throw new Error("Invalid or unsupported session file.")
  }
  useChatStore.getState().setMessages(data.messages)
  useTranscriptStore.getState().setMessages(data.transcripts ?? [])
  logger.info("session", "Imported session with", data.messages.length, "messages")
}
