// src/components/ChatPanel.tsx
//
// The main conversation surface: scrollable message list + input box with
// streaming send/stop, plus an empty state. Auto-scrolls to the latest message.

import React, { useEffect, useRef, useState } from "react"
import { AnimatePresence } from "framer-motion"
import { Send, Square, Trash2, MessageSquare } from "lucide-react"
import { useChatStore } from "../store/chatStore"
import { useStreamingChat } from "../hooks/useStreamingChat"
import { MessageBubble } from "./MessageBubble"

export const ChatPanel: React.FC = () => {
  const messages = useChatStore((s) => s.messages)
  const clear = useChatStore((s) => s.clear)
  const { send, cancel, isStreaming } = useStreamingChat()
  const [input, setInput] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Auto-scroll on new content.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [messages])

  const handleSend = async () => {
    if (!input.trim() || isStreaming) return
    const text = input
    setInput("")
    await send(text)
    inputRef.current?.focus()
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Messages */}
      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-slate-500 dark:text-slate-400">
            <MessageSquare className="h-8 w-8 opacity-50" />
            <p className="text-sm font-medium">Ask anything</p>
            <p className="max-w-xs text-xs opacity-80">
              Type a message, record your voice, or capture your screen. Responses stream in with
              Markdown &amp; code highlighting.
            </p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} />
            ))}
          </AnimatePresence>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-white/10 p-2.5">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
            rows={1}
            placeholder="Type a message…"
            className="max-h-32 flex-1 resize-none rounded-xl border border-white/15 bg-white/60 px-3 py-2 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-sky-400/60 dark:bg-white/5 dark:text-slate-100"
          />
          {messages.length > 0 && (
            <button
              onClick={clear}
              className="rounded-xl border border-white/15 p-2 text-slate-500 transition hover:bg-white/10 hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          {isStreaming ? (
            <button
              onClick={cancel}
              className="rounded-xl bg-red-500/90 p-2 text-white transition hover:bg-red-500"
            >
              <Square className="h-4 w-4" />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!input.trim()}
              className="rounded-xl bg-sky-600 p-2 text-white transition hover:bg-sky-500 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
