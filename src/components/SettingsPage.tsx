// src/components/SettingsPage.tsx
//
// Central configuration: provider + model, API keys (with .env fallback handled
// in main), OpenAI base URL, Ollama URL, auto-capture interval, theme, and the
// system prompt. Includes a connection test and session export/import.

import React, { useEffect, useMemo, useRef, useState } from "react"
import { CheckCircle2, XCircle, Loader2, Download, Upload, Eye, EyeOff } from "lucide-react"
import { useSettingsStore } from "../store/settingsStore"
import { exportSession, importSessionFromFile } from "../store/sessionStore"
import { AppSettings, ProviderId, ThemeMode } from "../types/electron"
import { logger } from "../lib/logger"

const MODEL_PRESETS: Record<ProviderId, string[]> = {
  gemini: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash", "gemini-1.5-flash", "gemini-1.5-pro"],
  // Fastest first. 8b-instant is the quickest; 70b-versatile trades a little
  // speed for stronger answers.
  groq: [
    "openai/gpt-oss-120b",
    "llama-3.1-8b-instant",
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-20b"
  ],
  openai: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini", "o4-mini"],
  ollama: ["llama3.2", "llava", "mistral", "codellama", "qwen2.5"]
}

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({
  label,
  hint,
  children
}) => (
  <label className="block space-y-1">
    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}</span>
    {children}
    {hint && <span className="block text-[10px] text-slate-400">{hint}</span>}
  </label>
)

const inputCls =
  "w-full rounded-lg border border-white/15 bg-white/60 px-2.5 py-1.5 text-sm text-slate-800 outline-none transition focus:border-sky-400/60 dark:bg-white/5 dark:text-slate-100"

export const SettingsPage: React.FC = () => {
  const settings = useSettingsStore((s) => s.settings)
  const active = useSettingsStore((s) => s.active)
  const update = useSettingsStore((s) => s.update)

  const [draft, setDraft] = useState<AppSettings | null>(settings)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [ollamaModels, setOllamaModels] = useState<string[]>([])
  const [showKeys, setShowKeys] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => setDraft(settings), [settings])

  useEffect(() => {
    if (draft?.provider === "ollama") {
      window.electronAPI.listOllamaModels().then(setOllamaModels).catch(() => setOllamaModels([]))
    }
  }, [draft?.provider])

  const presets = useMemo(
    () => (draft ? [...(draft.provider === "ollama" ? ollamaModels : []), ...MODEL_PRESETS[draft.provider]] : []),
    [draft, ollamaModels]
  )

  if (!draft) {
    return (
      <div className="flex h-full items-center justify-center text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    )
  }

  const set = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d))

  const commit = (patch: Partial<AppSettings>) => update(patch)

  const runTest = async () => {
    // Persist current draft first so the test uses the latest values.
    await update(draft)
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.electronAPI.testConnection()
      setTestResult({ ok: res.success, msg: res.success ? "Connection OK" : res.error || "Failed" })
    } catch (err: any) {
      setTestResult({ ok: false, msg: err?.message || "Failed" })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="h-full space-y-4 overflow-y-auto p-4 text-slate-800 dark:text-slate-100">
      {/* Provider */}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Provider">
          <select
            className={inputCls}
            value={draft.provider}
            onChange={(e) => {
              const provider = e.target.value as ProviderId
              const model = MODEL_PRESETS[provider][0]
              set("provider", provider)
              set("model", model)
              commit({ provider, model })
            }}
          >
            <option value="groq">Groq (fastest)</option>
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI-compatible</option>
            <option value="ollama">Ollama (local)</option>
          </select>
        </Field>

        <Field label="Model">
          <input
            className={inputCls}
            list="model-presets"
            value={draft.model}
            onChange={(e) => set("model", e.target.value)}
            onBlur={() => commit({ model: draft.model })}
            // Enter must also commit — losing the edit on close was a silent bug.
            onKeyDown={(e) => e.key === "Enter" && commit({ model: (e.target as HTMLInputElement).value })}
          />
          <datalist id="model-presets">
            {presets.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>
      </div>

      {/* Provider-specific credentials */}
      {draft.provider === "groq" && (
        <Field
          label="Groq API key"
          hint="Free key from console.groq.com. Falls back to GROQ_API_KEY in .env. Audio is transcribed with Whisper automatically."
        >
          <div className="relative">
            <input
              className={inputCls}
              type={showKeys ? "text" : "password"}
              placeholder="gsk_…"
              value={draft.groqApiKey}
              onChange={(e) => set("groqApiKey", e.target.value)}
              onBlur={() => commit({ groqApiKey: draft.groqApiKey })}
            />
            <KeyToggle show={showKeys} onToggle={() => setShowKeys((v) => !v)} />
          </div>
        </Field>
      )}

      {draft.provider === "gemini" && (
        <Field label="Gemini API key" hint="Stored locally. Falls back to GEMINI_API_KEY in .env if empty.">
          <div className="relative">
            <input
              className={inputCls}
              type={showKeys ? "text" : "password"}
              placeholder="AI…"
              value={draft.geminiApiKey}
              onChange={(e) => set("geminiApiKey", e.target.value)}
              onBlur={() => commit({ geminiApiKey: draft.geminiApiKey })}
            />
            <KeyToggle show={showKeys} onToggle={() => setShowKeys((v) => !v)} />
          </div>
        </Field>
      )}

      {draft.provider === "openai" && (
        <>
          <Field label="API key" hint="For OpenAI, Groq, OpenRouter, etc.">
            <div className="relative">
              <input
                className={inputCls}
                type={showKeys ? "text" : "password"}
                placeholder="sk-…"
                value={draft.openaiApiKey}
                onChange={(e) => set("openaiApiKey", e.target.value)}
                onBlur={() => commit({ openaiApiKey: draft.openaiApiKey })}
              />
              <KeyToggle show={showKeys} onToggle={() => setShowKeys((v) => !v)} />
            </div>
          </Field>
          <Field label="Base URL" hint="e.g. https://api.openai.com/v1 or a compatible endpoint">
            <input
              className={inputCls}
              value={draft.openaiBaseUrl}
              onChange={(e) => set("openaiBaseUrl", e.target.value)}
              onBlur={() => commit({ openaiBaseUrl: draft.openaiBaseUrl })}
            />
          </Field>
        </>
      )}

      {draft.provider === "ollama" && (
        <Field label="Ollama URL" hint="Make sure `ollama serve` is running.">
          <input
            className={inputCls}
            value={draft.ollamaUrl}
            onChange={(e) => set("ollamaUrl", e.target.value)}
            onBlur={() => commit({ ollamaUrl: draft.ollamaUrl })}
          />
        </Field>
      )}

      {/* Test connection */}
      <div className="flex items-center gap-2">
        <button
          onClick={runTest}
          disabled={testing}
          className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-sky-500 disabled:opacity-50"
        >
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          Test connection
        </button>
        {testResult && (
          <span className={`flex items-center gap-1 text-xs ${testResult.ok ? "text-emerald-400" : "text-red-400"}`}>
            {testResult.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
            {testResult.msg}
          </span>
        )}
        {active && !active.ready && active.error && (
          <span className="text-[11px] text-amber-400">{active.error}</span>
        )}
      </div>

      <hr className="border-white/10" />

      {/* Behaviour */}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Auto-capture interval (sec)" hint="0 disables auto-capture.">
          <input
            className={inputCls}
            type="number"
            min={0}
            max={600}
            value={draft.captureIntervalSec}
            onChange={(e) => set("captureIntervalSec", Number(e.target.value))}
            onBlur={() => commit({ captureIntervalSec: draft.captureIntervalSec })}
          />
        </Field>
        <Field label="Theme">
          <select
            className={inputCls}
            value={draft.theme}
            onChange={(e) => {
              const theme = e.target.value as ThemeMode
              set("theme", theme)
              commit({ theme })
            }}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">System</option>
          </select>
        </Field>
      </div>

      <Field label="System prompt" hint="Sets the assistant's behaviour and tone.">
        <textarea
          className={`${inputCls} h-24 resize-none`}
          value={draft.systemPrompt}
          onChange={(e) => set("systemPrompt", e.target.value)}
          onBlur={() => commit({ systemPrompt: draft.systemPrompt })}
        />
      </Field>

      <hr className="border-white/10" />

      {/* Session */}
      <div className="space-y-1">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Session</span>
        <div className="flex gap-2">
          <button
            onClick={exportSession}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/20"
          >
            <Download className="h-3.5 w-3.5" /> Export
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/20"
          >
            <Upload className="h-3.5 w-3.5" /> Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (file) {
                try {
                  await importSessionFromFile(file)
                } catch (err) {
                  logger.error("settings", "import failed", err)
                }
              }
              e.target.value = ""
            }}
          />
        </div>
      </div>
    </div>
  )
}

const KeyToggle: React.FC<{ show: boolean; onToggle: () => void }> = ({ show, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
  >
    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
  </button>
)
