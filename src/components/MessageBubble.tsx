// src/components/MessageBubble.tsx
//
// Renders a single chat message. Assistant messages support Markdown with GitHub
// flavour + syntax-highlighted, copyable code blocks. User messages are shown as
// plain text bubbles. A blinking caret indicates active streaming.

import React, { useState, memo } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import rehypeHighlight from "rehype-highlight"
import { motion } from "framer-motion"
import { Copy, Check, AlertTriangle } from "lucide-react"
import { ChatMessage } from "../types/app"
import { cn } from "../lib/utils"
// Syntax-highlight theme lives in index.css (.hljs-* rules) to avoid depending
// on highlight.js's package export map for CSS.

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
      className="absolute right-2 top-2 rounded-md bg-white/10 p-1.5 text-white/70 opacity-0 transition hover:bg-white/20 group-hover:opacity-100"
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  )
}

// Custom renderer for fenced code blocks vs. inline code.
const markdownComponents = {
  code({ inline, className, children, ...props }: any) {
    const text = String(children).replace(/\n$/, "")
    if (inline) {
      return (
        <code
          className="rounded bg-black/20 px-1 py-0.5 font-mono text-[0.85em] dark:bg-white/10"
          {...props}
        >
          {children}
        </code>
      )
    }
    return (
      <div className="group relative my-2">
        <CopyButton text={text} />
        <pre className="overflow-x-auto rounded-lg bg-[#0d1117] p-3 text-xs leading-relaxed">
          <code className={className} {...props}>
            {children}
          </code>
        </pre>
      </div>
    )
  },
  a({ children, ...props }: any) {
    return (
      <a className="text-sky-400 underline underline-offset-2" target="_blank" rel="noreferrer" {...props}>
        {children}
      </a>
    )
  }
}

export const MessageBubble = memo(function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user"
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={cn("flex w-full", isUser ? "justify-end" : "justify-start")}
    >
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-sm",
          isUser
            ? "bg-sky-600 text-white"
            : message.error
              ? "border border-red-400/40 bg-red-500/10 text-red-200"
              : "bg-white/80 text-slate-800 dark:bg-white/10 dark:text-slate-100"
        )}
      >
        {message.imagePreview && (
          <img
            src={message.imagePreview}
            alt="attachment"
            className="mb-2 max-h-40 rounded-lg border border-white/20 object-cover"
          />
        )}

        {isUser ? (
          <span className="whitespace-pre-wrap break-words">{message.content}</span>
        ) : message.error ? (
          <span className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span className="break-words">{message.content}</span>
          </span>
        ) : (
          <div className="prose-chat break-words">
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={markdownComponents}>
              {message.content || (message.streaming ? "" : "")}
            </ReactMarkdown>
            {message.streaming && (
              <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-current align-middle" />
            )}
          </div>
        )}
      </div>
    </motion.div>
  )
})
