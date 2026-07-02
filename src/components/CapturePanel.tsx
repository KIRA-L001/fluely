// src/components/CapturePanel.tsx
//
// Screen capture surface: manual capture, auto-capture toggle (interval from
// settings), and a preview grid with timestamps. Each shot can be analyzed by
// the vision model, OCR'd to text, or removed.

import React, { useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { Camera, Play, Square, Trash2, ScanText, Sparkles, Loader2, X } from "lucide-react"
import { useCaptureStore } from "../store/captureStore"
import { useSettingsStore } from "../store/settingsStore"
import { useAutoCapture } from "../hooks/useAutoCapture"
import { useChatStore } from "../store/chatStore"
import { extractText } from "../services/ocrService"
import { cn } from "../lib/utils"

const fmtTime = (t: number) => new Date(t).toLocaleTimeString()

export const CapturePanel: React.FC = () => {
  const shots = useCaptureStore((s) => s.shots)
  const remove = useCaptureStore((s) => s.remove)
  const clear = useCaptureStore((s) => s.clear)
  const setOcr = useCaptureStore((s) => s.setOcr)
  const intervalSec = useSettingsStore((s) => s.settings?.captureIntervalSec ?? 0)

  const { active, error, captureNow, startAuto, stopAuto } = useAutoCapture(intervalSec)
  const [busy, setBusy] = useState<string | null>(null) // shotId currently working

  const analyze = async (id: string, base64: string, mimeType: string, dataUrl: string) => {
    setBusy(id + ":analyze")
    try {
      const chat = useChatStore.getState()
      chat.addMessage("user", "🖼️ Analyze this capture", { imagePreview: dataUrl })
      const res = await window.electronAPI.analyzeImageFromBase64(
        base64,
        mimeType,
        undefined,
        chat.historyForContext()
      )
      chat.addMessage("assistant", res.text)
    } catch (err: any) {
      useChatStore.getState().addMessage("assistant", err?.message || "Analysis failed.", { error: true })
    } finally {
      setBusy(null)
    }
  }

  const ocr = async (id: string, dataUrl: string) => {
    setBusy(id + ":ocr")
    try {
      const text = await extractText(dataUrl)
      setOcr(id, text || "(no text found)")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 p-2.5">
        <button
          onClick={() => captureNow()}
          className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-sky-500"
        >
          <Camera className="h-3.5 w-3.5" /> Capture now
        </button>
        {active ? (
          <button
            onClick={stopAuto}
            className="flex items-center gap-1.5 rounded-lg bg-red-500/90 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-red-500"
          >
            <Square className="h-3.5 w-3.5" /> Stop auto
          </button>
        ) : (
          <button
            onClick={startAuto}
            disabled={intervalSec <= 0}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/20 disabled:opacity-40"
          >
            <Play className="h-3.5 w-3.5" /> Auto {intervalSec > 0 ? `(${intervalSec}s)` : ""}
          </button>
        )}
        {shots.length > 0 && (
          <button
            onClick={clear}
            className="ml-auto flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-slate-400 transition hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>

      {error && <div className="px-3 py-1.5 text-[11px] text-red-400">{error}</div>}

      {/* Grid */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {shots.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-slate-500 dark:text-slate-400">
            <Camera className="h-8 w-8 opacity-50" />
            <p className="text-sm font-medium">No captures yet</p>
            <p className="max-w-xs text-xs opacity-80">
              Click “Capture now” to grab your screen, window, or a browser tab, then analyze it
              with vision or extract text via OCR.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <AnimatePresence initial={false}>
              {shots.map((shot) => (
                <motion.div
                  key={shot.id}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  className="group relative overflow-hidden rounded-xl border border-white/10 bg-white/5"
                >
                  <img src={shot.dataUrl} alt="capture" className="h-28 w-full object-cover" />
                  <button
                    onClick={() => remove(shot.id)}
                    className="absolute right-1.5 top-1.5 rounded-md bg-black/50 p-1 text-white/80 opacity-0 transition hover:bg-black/70 group-hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-2 py-1 text-[10px] text-white/90">
                    {fmtTime(shot.createdAt)}
                  </div>

                  <div className="flex gap-1 p-1.5">
                    <button
                      onClick={() => analyze(shot.id, shot.base64, shot.mimeType, shot.dataUrl)}
                      disabled={!!busy}
                      className="flex flex-1 items-center justify-center gap-1 rounded-md bg-sky-600/80 py-1 text-[10px] font-medium text-white transition hover:bg-sky-600 disabled:opacity-40"
                    >
                      {busy === shot.id + ":analyze" ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      Analyze
                    </button>
                    <button
                      onClick={() => ocr(shot.id, shot.dataUrl)}
                      disabled={!!busy}
                      className="flex flex-1 items-center justify-center gap-1 rounded-md bg-white/10 py-1 text-[10px] font-medium text-white/80 transition hover:bg-white/20 disabled:opacity-40"
                    >
                      {busy === shot.id + ":ocr" ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ScanText className="h-3 w-3" />
                      )}
                      OCR
                    </button>
                  </div>

                  {shot.ocrText && (
                    <div className={cn("max-h-24 overflow-y-auto border-t border-white/10 px-2 py-1 text-[10px] text-slate-300")}>
                      {shot.ocrText}
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  )
}
