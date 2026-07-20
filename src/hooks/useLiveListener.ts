// src/hooks/useLiveListener.ts
//
// Hands-free continuous listening. Captures system/loopback audio (the other
// person in a call) and uses lightweight voice-activity detection: whenever
// speech is followed by ~SILENCE_MS of quiet, the spoken segment is "flushed"
// (transcoded to WAV and handed to onUtterance) and listening continues. The
// user presses start once and stop once.

import { useCallback, useEffect, useRef, useState } from "react"
import { transcodeToWav, TranscodedAudio } from "../services/audioTranscode"
import { logger } from "../lib/logger"

// Tunables. Loopback audio is digitally silent when nothing plays, so the
// speech threshold can be low. SILENCE_MS is how long a pause must last before
// we treat an utterance as finished.
const SPEECH_LEVEL = 0.05
// ponytail: fixed end-of-utterance pause. 1200ms trades a little mid-sentence
// risk for ~1.3s faster replies; raise if it cuts people off.
const SILENCE_MS = 1200
const MIN_SEGMENT_BYTES = 2500

interface Options {
  onUtterance: (wav: TranscodedAudio) => void
}

export function useLiveListener({ onUtterance }: Options) {
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState<string | null>(null)

  // Latest callback without re-subscribing the RAF loop.
  const onUtteranceRef = useRef(onUtterance)
  useEffect(() => {
    onUtteranceRef.current = onUtterance
  }, [onUtterance])

  const listeningRef = useRef(false)
  const displayStreamRef = useRef<MediaStream | null>(null)
  const audioStreamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const mimeTypeRef = useRef<string>("")

  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const rafRef = useRef<number | null>(null)

  const hasSpeechRef = useRef(false)
  const lastSpeechTsRef = useRef(0)

  const cleanup = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    audioCtxRef.current?.close().catch(() => {})
    audioCtxRef.current = null
    analyserRef.current = null
    displayStreamRef.current?.getTracks().forEach((t) => t.stop())
    displayStreamRef.current = null
    audioStreamRef.current = null
    recorderRef.current = null
    chunksRef.current = []
    setLevel(0)
    setSpeaking(false)
  }, [])

  // Begin recording a fresh segment on the live audio stream.
  const startSegmentRecorder = useCallback(() => {
    const stream = audioStreamRef.current
    if (!stream) return
    const mime = mimeTypeRef.current
    const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
    chunksRef.current = []
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data)
    }
    recorder.start()
    recorderRef.current = recorder
    hasSpeechRef.current = false
    lastSpeechTsRef.current = Date.now()
  }, [])

  // Finish the current segment; restart immediately so we keep listening.
  const flushSegment = useCallback((final = false) => {
    const recorder = recorderRef.current
    if (!recorder) return
    recorderRef.current = null
    const speechOccurred = hasSpeechRef.current

    recorder.onstop = async () => {
      const blob = new Blob(chunksRef.current, {
        type: chunksRef.current[0]?.type || "audio/webm"
      })
      chunksRef.current = []

      // Keep listening unless this was the final flush (Stop pressed).
      if (!final && listeningRef.current) startSegmentRecorder()
      else if (final) cleanup()

      if (speechOccurred && blob.size > MIN_SEGMENT_BYTES) {
        try {
          const wav = await transcodeToWav(blob)
          onUtteranceRef.current?.(wav)
        } catch (err) {
          logger.error("listener", "segment transcode failed", err)
        }
      }
    }
    recorder.stop()
  }, [cleanup, startSegmentRecorder])

  // Per-frame level metering + silence detection.
  const tick = useCallback(() => {
    const analyser = analyserRef.current
    if (!analyser || !listeningRef.current) return
    const data = new Uint8Array(analyser.frequencyBinCount)
    analyser.getByteTimeDomainData(data)
    let sum = 0
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128
      sum += v * v
    }
    const lvl = Math.min(1, Math.sqrt(sum / data.length) * 3)
    setLevel(lvl)

    const now = Date.now()
    if (lvl > SPEECH_LEVEL) {
      hasSpeechRef.current = true
      lastSpeechTsRef.current = now
      setSpeaking(true)
    } else {
      setSpeaking(false)
      // End of utterance: speech happened, then a long enough pause.
      if (hasSpeechRef.current && now - lastSpeechTsRef.current >= SILENCE_MS) {
        flushSegment(false)
      }
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [flushSegment])

  const start = useCallback(async () => {
    setError(null)
    try {
      // System/loopback audio (interviewer), not the mic. Video is discarded.
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
        systemAudio: "include"
      } as MediaStreamConstraints & { systemAudio?: string })
      display.getVideoTracks().forEach((t) => t.stop())

      const audioTracks = display.getAudioTracks()
      if (audioTracks.length === 0) {
        display.getTracks().forEach((t) => t.stop())
        throw new Error(
          "No system audio available. Loopback capture works on Windows 10 (2004+). On macOS install a loopback device such as BlackHole."
        )
      }

      const audioStream = new MediaStream(audioTracks)
      displayStreamRef.current = display
      audioStreamRef.current = audioStream

      mimeTypeRef.current = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : ""

      // Analyser for level + VAD.
      const AudioCtx: typeof AudioContext =
        window.AudioContext || (window as any).webkitAudioContext
      const ctx = new AudioCtx()
      audioCtxRef.current = ctx
      const source = ctx.createMediaStreamSource(audioStream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      analyserRef.current = analyser

      startSegmentRecorder()
      listeningRef.current = true
      setListening(true)
      rafRef.current = requestAnimationFrame(tick)
      logger.info("listener", "Live listening started")
    } catch (err: any) {
      const msg =
        err?.name === "NotAllowedError"
          ? "System-audio capture was blocked. Allow it and try again."
          : err?.message || "Could not start listening."
      setError(msg)
      cleanup()
      listeningRef.current = false
      setListening(false)
    }
  }, [cleanup, startSegmentRecorder, tick])

  const stop = useCallback(() => {
    if (!listeningRef.current) return
    listeningRef.current = false
    setListening(false)
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    // Flush whatever is buffered (process trailing speech), then clean up.
    if (recorderRef.current) flushSegment(true)
    else cleanup()
    logger.info("listener", "Live listening stopped")
  }, [flushSegment, cleanup])

  // Release everything on unmount.
  useEffect(() => {
    return () => {
      listeningRef.current = false
      cleanup()
    }
  }, [cleanup])

  return { listening, speaking, level, error, start, stop }
}
