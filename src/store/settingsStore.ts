// src/store/settingsStore.ts
//
// Mirrors persisted main-process settings in the renderer and applies side
// effects (theme class on <html>). The main process remains the source of truth;
// this store caches and forwards updates over IPC.

import { create } from "zustand"
import { AppSettings, ActiveProvider, ThemeMode } from "../types/electron"
import { logger } from "../lib/logger"

interface SettingsState {
  settings: AppSettings | null
  active: ActiveProvider | null
  loaded: boolean
  load: () => Promise<void>
  update: (patch: Partial<AppSettings>) => Promise<void>
  refreshActive: () => Promise<void>
}

/** Apply the theme to the document root so Tailwind `dark:` variants work. */
export function applyTheme(mode: ThemeMode) {
  const root = document.documentElement
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches
  const dark = mode === "dark" || (mode === "system" && prefersDark)
  root.classList.toggle("dark", dark)
  root.classList.toggle("light", !dark)
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: null,
  active: null,
  loaded: false,

  load: async () => {
    try {
      const settings = await window.electronAPI.getSettings()
      applyTheme(settings.theme)
      set({ settings, loaded: true })
      await get().refreshActive()

      // Keep in sync if another window changes settings.
      window.electronAPI.onSettingsChanged((s) => {
        applyTheme(s.theme)
        set({ settings: s })
      })
    } catch (err) {
      logger.error("settings", "Failed to load settings", err)
      set({ loaded: true })
    }
  },

  update: async (patch) => {
    try {
      const updated = await window.electronAPI.updateSettings(patch)
      applyTheme(updated.theme)
      set({ settings: updated })
      await get().refreshActive()
    } catch (err) {
      logger.error("settings", "Failed to update settings", err)
    }
  },

  refreshActive: async () => {
    try {
      const active = await window.electronAPI.getActiveProvider()
      set({ active })
    } catch (err) {
      logger.error("settings", "Failed to get active provider", err)
    }
  }
}))
