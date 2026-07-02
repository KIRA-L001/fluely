// src/store/captureStore.ts
// Captured screen frames with previews, timestamps, and optional OCR text.

import { create } from "zustand"
import { CaptureShot } from "../types/app"

const MAX_SHOTS = 20

interface CaptureState {
  shots: CaptureShot[]
  add: (shot: Omit<CaptureShot, "id" | "createdAt">) => string
  remove: (id: string) => void
  setOcr: (id: string, ocrText: string) => void
  clear: () => void
}

export const useCaptureStore = create<CaptureState>((set) => ({
  shots: [],
  add: (shot) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`
    set((s) => ({
      shots: [{ ...shot, id, createdAt: Date.now() }, ...s.shots].slice(0, MAX_SHOTS)
    }))
    return id
  },
  remove: (id) => set((s) => ({ shots: s.shots.filter((x) => x.id !== id) })),
  setOcr: (id, ocrText) =>
    set((s) => ({ shots: s.shots.map((x) => (x.id === id ? { ...x, ocrText } : x)) })),
  clear: () => set({ shots: [] })
}))
