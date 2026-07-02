// src/components/ThemeToggle.tsx
// Cycles dark -> light -> system and persists via settings.

import React from "react"
import { Moon, Sun, Monitor } from "lucide-react"
import { useSettingsStore } from "../store/settingsStore"
import { ThemeMode } from "../types/electron"

const NEXT: Record<ThemeMode, ThemeMode> = { dark: "light", light: "system", system: "dark" }

export const ThemeToggle: React.FC = () => {
  const theme = useSettingsStore((s) => s.settings?.theme ?? "dark")
  const update = useSettingsStore((s) => s.update)
  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor
  return (
    <button
      onClick={() => update({ theme: NEXT[theme] })}
      className="rounded-lg bg-white/10 p-1.5 text-white/80 transition hover:bg-white/20"
    >
      <Icon className="h-4 w-4" />
    </button>
  )
}
