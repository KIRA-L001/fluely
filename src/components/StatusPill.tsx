// src/components/StatusPill.tsx
// Compact indicator of the active provider/model and readiness.

import React from "react"
import { useSettingsStore } from "../store/settingsStore"
import { cn } from "../lib/utils"

const PROVIDER_ICON: Record<string, string> = {
  gemini: "☁️",
  groq: "⚡",
  openai: "🤖",
  ollama: "🏠"
}

export const StatusPill: React.FC = () => {
  const active = useSettingsStore((s) => s.active)
  if (!active) return null
  const ok = active.ready
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium",
        ok
          ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
          : "border-amber-400/30 bg-amber-400/10 text-amber-300"
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          ok ? "bg-emerald-400" : "bg-amber-400"
        )}
      />
      <span>{PROVIDER_ICON[active.provider] ?? ""}</span>
      <span className="max-w-[120px] truncate">{active.model}</span>
    </div>
  )
}
