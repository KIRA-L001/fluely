// src/store/chatStore.ts
//
// Chat history + streaming state. Provides the small set of mutations the
// streaming hook needs (add user turn, open an assistant turn, append tokens,
// finalize/error) plus conversation-memory helpers.

import { create } from "zustand"
import { ChatMessage, MessageRole } from "../types/app"
import { ChatTurn } from "../types/electron"

const uid = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`

interface ChatState {
  messages: ChatMessage[]
  addMessage: (role: MessageRole, content: string, extra?: Partial<ChatMessage>) => string
  /** Open an empty assistant message and return its id for streaming. */
  startAssistant: () => string
  appendChunk: (id: string, delta: string) => void
  setContent: (id: string, content: string) => void
  finishAssistant: (id: string, full?: string) => void
  failMessage: (id: string, message: string) => void
  setMessages: (messages: ChatMessage[]) => void
  clear: () => void
  /** Recent turns as provider history (excludes streaming/error placeholders). */
  historyForContext: (limit?: number) => ChatTurn[]
}

export const useChatStore = create<ChatState>((set, get) => ({
  messages: [],

  addMessage: (role, content, extra) => {
    const id = uid()
    set((s) => ({
      messages: [...s.messages, { id, role, content, createdAt: Date.now(), ...extra }]
    }))
    return id
  },

  startAssistant: () => {
    const id = uid()
    set((s) => ({
      messages: [
        ...s.messages,
        { id, role: "assistant", content: "", createdAt: Date.now(), streaming: true }
      ]
    }))
    return id
  },

  appendChunk: (id, delta) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === id ? { ...m, content: m.content + delta } : m
      )
    })),

  setContent: (id, content) =>
    set((s) => ({
      messages: s.messages.map((m) => (m.id === id ? { ...m, content } : m))
    })),

  finishAssistant: (id, full) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === id ? { ...m, streaming: false, content: full ?? m.content } : m
      )
    })),

  failMessage: (id, message) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === id ? { ...m, streaming: false, error: true, content: message } : m
      )
    })),

  setMessages: (messages) => set({ messages }),

  clear: () => set({ messages: [] }),

  historyForContext: (limit = 10) => {
    const msgs = get()
      .messages.filter((m) => !m.error && m.content.trim().length > 0)
      .slice(-limit)
    return msgs.map((m) => ({ role: m.role, content: m.content }))
  }
}))
