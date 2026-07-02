// src/components/TopBar.tsx
//
// Draggable title bar with brand, view tabs, recorder, status, and window/app
// controls. The bar itself is the OS drag region; interactive controls opt out
// via the `no-drag` class (see index.css).

import React from "react"
import { MessageSquare, Camera, Settings as SettingsIcon, LogOut, Minus } from "lucide-react"
import { RecorderButton } from "./RecorderButton"
import { StatusPill } from "./StatusPill"
import { ThemeToggle } from "./ThemeToggle"
import { cn } from "../lib/utils"

export type ViewKey = "chat" | "capture" | "settings"

interface TopBarProps {
  view: ViewKey
  setView: (v: ViewKey) => void
}

const Tab: React.FC<{
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
}> = ({ active, onClick, icon, label }) => (
  <button
    onClick={onClick}
    className={cn(
      "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition no-drag",
      active ? "bg-white/20 text-white" : "text-white/70 hover:bg-white/10"
    )}
  >
    {icon}
    <span className="hidden sm:inline">{label}</span>
  </button>
)

export const TopBar: React.FC<TopBarProps> = ({ view, setView }) => {
  return (
    <div className="draggable flex items-center gap-2 border-b border-white/10 bg-black/30 px-2.5 py-1.5 backdrop-blur-md">
      {/* Brand */}
      <div className="flex select-none items-center gap-1.5 pr-1">
        <span className="text-sm">👁️</span>
        <span className="hidden text-xs font-semibold text-white/90 md:inline">Cluely</span>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1">
        <Tab active={view === "chat"} onClick={() => setView("chat")} icon={<MessageSquare className="h-3.5 w-3.5" />} label="Chat" />
        <Tab active={view === "capture"} onClick={() => setView("capture")} icon={<Camera className="h-3.5 w-3.5" />} label="Capture" />
      </div>

      <div className="ml-auto flex items-center gap-2 no-drag">
        <RecorderButton />
        <StatusPill />
        <ThemeToggle />
        <button
          onClick={() => setView("settings")}
          className={cn(
            "rounded-lg p-1.5 transition",
            view === "settings" ? "bg-white/20 text-white" : "text-white/80 hover:bg-white/20"
          )}
        >
          <SettingsIcon className="h-4 w-4" />
        </button>
        <button
          onClick={() => window.electronAPI.toggleWindow()}
          className="rounded-lg p-1.5 text-white/80 transition hover:bg-white/20"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          onClick={() => window.electronAPI.quitApp()}
          className="rounded-lg p-1.5 text-red-400/80 transition hover:bg-red-500/20 hover:text-red-400"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
