// src/hooks/useAutoCapture.ts
//
// Manual + configurable automatic screen capture. Wraps captureService and
// pushes frames into captureStore. The interval is driven by settings
// (captureIntervalSec); 0 disables auto-capture.

import { useCallback, useEffect, useRef, useState } from "react"
import { captureOnce, startCapture, stopCapture, isCapturing } from "../services/captureService"
import { useCaptureStore } from "../store/captureStore"
import { logger } from "../lib/logger"

export function useAutoCapture(intervalSec: number) {
  const [active, setActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const add = useCaptureStore((s) => s.add)

  const captureNow = useCallback(async () => {
    try {
      setError(null)
      const frame = await captureOnce()
      add({
        dataUrl: frame.dataUrl,
        base64: frame.base64,
        mimeType: frame.mimeType,
        source: "screen"
      })
      return frame
    } catch (err: any) {
      // User cancelled the picker, or capture failed.
      const msg = err?.message || "Screen capture failed."
      if (!/permission|cancel|dismiss/i.test(msg)) setError(msg)
      logger.warn("capture", "captureNow failed", msg)
      return null
    }
  }, [add])

  const startAuto = useCallback(async () => {
    try {
      if (!isCapturing()) await startCapture()
      setActive(true)
    } catch (err: any) {
      setError(err?.message || "Could not start capture.")
      setActive(false)
    }
  }, [])

  const stopAuto = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current)
    timerRef.current = null
    stopCapture()
    setActive(false)
  }, [])

  // Drive the interval when active + interval configured.
  useEffect(() => {
    if (!active || intervalSec <= 0) {
      if (timerRef.current) clearInterval(timerRef.current)
      timerRef.current = null
      return
    }
    timerRef.current = setInterval(() => {
      captureNow()
    }, intervalSec * 1000)
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [active, intervalSec, captureNow])

  // Cleanup on unmount.
  useEffect(() => () => stopAuto(), [stopAuto])

  return { active, error, captureNow, startAuto, stopAuto, isCapturing }
}
