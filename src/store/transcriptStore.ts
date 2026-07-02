// src/store/transcriptStore.ts
// Voice transcription history.

import { create } from "zustand"
import { TranscriptEntry } from "../types/app"

interface TranscriptState {
  entries: TranscriptEntry[]
  add: (text: string, durationMs?: number) => string
  setMessages: (entries: TranscriptEntry[]) => void
  clear: () => void
}

export const useTranscriptStore = create<TranscriptState>((set) => ({
  entries: [],
  add: (text, durationMs) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`
    set((s) => ({ entries: [{ id, text, durationMs, createdAt: Date.now() }, ...s.entries] }))
    return id
  },
  setMessages: (entries) => set({ entries }),
  clear: () => set({ entries: [] })
}))
