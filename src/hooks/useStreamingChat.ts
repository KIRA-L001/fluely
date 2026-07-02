// src/hooks/useStreamingChat.ts
//
// Orchestrates a streaming chat turn: pushes the user message, opens an
// assistant placeholder, streams tokens into it, and supports cancellation.
// Conversation memory is provided by chatStore.historyForContext().

import { useCallback, useRef, useState } from "react"
import { useChatStore } from "../store/chatStore"
import { MediaPart } from "../types/electron"
import { logger } from "../lib/logger"

export function useStreamingChat() {
  const [isStreaming, setIsStreaming] = useState(false)
  const cancelRef = useRef<(() => void) | null>(null)

  const send = useCallback(
    async (
      prompt: string,
      opts?: { media?: MediaPart[]; imagePreview?: string; displayText?: string }
    ) => {
      const trimmed = prompt.trim()
      if (!trimmed && !opts?.media?.length) return

      const chat = useChatStore.getState()
      // `displayText` lets callers show a friendly label (e.g. "🎧 Interviewer
      // audio") while sending a different, fuller prompt to the model.
      chat.addMessage("user", opts?.displayText ?? trimmed ?? "(image)", {
        imagePreview: opts?.imagePreview
      })
      // Build history from turns BEFORE the assistant placeholder.
      const history = chat.historyForContext()
      const assistantId = chat.startAssistant()
      setIsStreaming(true)

      let gotFirstChunk = false
      return new Promise<void>((resolve) => {
        const handle = window.electronAPI.chatStream(
          { prompt: trimmed, history, media: opts?.media },
          {
            // Transient status (e.g. rate-limit countdown) shows in the bubble
            // until the real answer starts, so it never looks frozen.
            onStatus: (message) => {
              if (!gotFirstChunk) useChatStore.getState().setContent(assistantId, `⏳ ${message}`)
            },
            onChunk: (delta) => {
              if (!gotFirstChunk) {
                gotFirstChunk = true
                useChatStore.getState().setContent(assistantId, "")
              }
              useChatStore.getState().appendChunk(assistantId, delta)
            },
            onDone: (full) => {
              useChatStore.getState().finishAssistant(assistantId, full)
              setIsStreaming(false)
              cancelRef.current = null
              resolve()
            },
            onError: (message) => {
              logger.error("chat", "stream error:", message)
              useChatStore.getState().failMessage(assistantId, message)
              setIsStreaming(false)
              cancelRef.current = null
              resolve()
            }
          }
        )
        cancelRef.current = handle.cancel
      })
    },
    []
  )

  const cancel = useCallback(() => {
    cancelRef.current?.()
    cancelRef.current = null
    setIsStreaming(false)
  }, [])

  return { send, cancel, isStreaming }
}
