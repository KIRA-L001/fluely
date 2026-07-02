// src/components/RecorderButton.tsx
//
// Hands-free "Listen" toggle. Press once to start continuously capturing the
// interviewer's (system/loopback) audio; on each ~2.5s pause the spoken segment
// is transcribed (shown verbatim as the user's turn) and the AI answer streams
// in. Press again to stop. Never records your microphone.

import React, { useCallback } from "react"
import { motion } from "framer-motion"
import { Headphones, Square } from "lucide-react"
import { useLiveListener } from "../hooks/useLiveListener"
import { useChatStore } from "../store/chatStore"
import { useTranscriptStore } from "../store/transcriptStore"
import { useStreamingChat } from "../hooks/useStreamingChat"
import { TranscodedAudio } from "../services/audioTranscode"
import { cn } from "../lib/utils"

const ANSWER_PROMPT = (transcript: string) =>
  `The interviewer/other person just said:\n"""${transcript}"""\n\n` +
  "Answer this directly and concisely so I can say it out loud in a live conversation. " +
  "Use short Markdown, no preamble."

export const RecorderButton: React.FC = () => {
  const { send } = useStreamingChat()

  // Handle each detected utterance: transcribe → show words → stream answer.
  const handleUtterance = useCallback(
    async (wav: TranscodedAudio) => {
      try {
        const transcript = (await window.electronAPI.transcribeAudio(wav.base64, wav.mimeType)).trim()
        if (!transcript) return
        useTranscriptStore.getState().add(transcript, wav.durationMs)
        // Show the actual words as the user's turn, then stream the answer.
        await send(ANSWER_PROMPT(transcript), { displayText: transcript })
      } catch (err: any) {
        useChatStore
          .getState()
          .addMessage("assistant", err?.message || "Could not process audio.", { error: true })
      }
    },
    [send]
  )

  const { listening, speaking, level, error, start, stop } = useLiveListener({
    onUtterance: handleUtterance
  })

  return (
    <div className="flex flex-col items-center">
      <button
        onClick={() => (listening ? stop() : start())}
        className={cn(
          "relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
          listening ? "bg-red-500/90 text-white" : "bg-white/10 text-white/80 hover:bg-white/20"
        )}
      >
        {listening ? (
          <>
            {/* Level-reactive ring while capturing */}
            <motion.span
              className="absolute inset-0 rounded-lg ring-2 ring-red-300/70"
              animate={{ opacity: 0.3 + level * 0.7, scale: 1 + level * 0.06 }}
              transition={{ duration: 0.08 }}
            />
            <Square className="h-3.5 w-3.5" />
            <span className="relative flex items-center gap-1">
              Stop
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  speaking ? "bg-white animate-pulse" : "bg-white/50"
                )}
              />
            </span>
          </>
        ) : (
          <>
            <Headphones className="h-3.5 w-3.5" />
            <span>Listen</span>
          </>
        )}
      </button>
      {error && <span className="mt-1 max-w-[160px] text-[10px] text-red-400">{error}</span>}
    </div>
  )
}
