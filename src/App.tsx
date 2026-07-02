// src/App.tsx
//
// Root of the assistant UI. Loads settings, renders the draggable TopBar and the
// active view (Chat / Capture / Settings), and bridges the global-shortcut
// screenshot flow (Cmd/Ctrl+H) into the chat as a vision analysis.

import React, { useEffect, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { TopBar, ViewKey } from "./components/TopBar"
import { ChatPanel } from "./components/ChatPanel"
import { CapturePanel } from "./components/CapturePanel"
import { SettingsPage } from "./components/SettingsPage"
import { useSettingsStore } from "./store/settingsStore"
import { useChatStore } from "./store/chatStore"
import { logger } from "./lib/logger"

const App: React.FC = () => {
  const [view, setView] = useState<ViewKey>("chat")
  const loadSettings = useSettingsStore((s) => s.load)

  // Bootstrap settings + theme once.
  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  // Bridge the global screenshot shortcut into the chat: when a screenshot is
  // taken, analyze it with the vision model and show the result.
  useEffect(() => {
    const off = window.electronAPI.onScreenshotTaken(async (data) => {
      try {
        const chat = useChatStore.getState()
        chat.addMessage("user", "🖼️ Screenshot", { imagePreview: data.preview })
        setView("chat")
        const res = await window.electronAPI.analyzeImageFile(data.path)
        chat.addMessage("assistant", res.text)
      } catch (err: any) {
        logger.error("app", "screenshot analysis failed", err)
        useChatStore
          .getState()
          .addMessage("assistant", err?.message || "Screenshot analysis failed.", { error: true })
      }
    })
    return off
  }, [])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-900/70 text-slate-100 backdrop-blur-xl">
      <TopBar view={view} setView={setView} />
      <div className="relative min-h-0 flex-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={view}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0"
          >
            {view === "chat" && <ChatPanel />}
            {view === "capture" && <CapturePanel />}
            {view === "settings" && <SettingsPage />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

export default App
