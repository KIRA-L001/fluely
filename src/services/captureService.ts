// src/services/captureService.ts
//
// Screen capture via getDisplayMedia(). The main process registers a
// setDisplayMediaRequestHandler so this works in Electron and lets the user pick
// a screen/window/tab (native picker where supported). We keep one active stream
// and grab frames from it on demand for manual + interval capture.

import { logger } from "../lib/logger"

export interface CapturedFrame {
  dataUrl: string // image/png data URL for preview
  base64: string // base64 without prefix for the model
  mimeType: "image/png"
  width: number
  height: number
}

let activeStream: MediaStream | null = null
let video: HTMLVideoElement | null = null

/** Whether a capture stream is currently active. */
export function isCapturing(): boolean {
  return !!activeStream && activeStream.active
}

/**
 * Start (or restart) a display capture stream. Prompts the user to choose a
 * source. Returns a label for the chosen source.
 */
export async function startCapture(): Promise<string> {
  stopCapture()
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 5 },
    audio: false
  })
  activeStream = stream

  // If the user stops sharing via the OS UI, clean up.
  stream.getVideoTracks().forEach((track) => {
    track.addEventListener("ended", () => stopCapture())
  })

  video = document.createElement("video")
  video.srcObject = stream
  video.muted = true
  await video.play()
  // Give the video a moment to receive its first frame.
  await new Promise((r) => setTimeout(r, 250))

  const label = stream.getVideoTracks()[0]?.label || "Screen"
  logger.info("capture", "Started capture:", label)
  return label
}

/** Grab a single frame from the active stream as PNG. */
export async function grabFrame(): Promise<CapturedFrame> {
  if (!activeStream || !video) {
    throw new Error("No active capture. Start screen sharing first.")
  }
  const width = video.videoWidth || 1280
  const height = video.videoHeight || 720
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Could not get canvas context")
  ctx.drawImage(video, 0, 0, width, height)
  const dataUrl = canvas.toDataURL("image/png")
  const base64 = dataUrl.split(",")[1]
  return { dataUrl, base64, mimeType: "image/png", width, height }
}

/** Convenience: start (if needed), grab one frame, and keep the stream open. */
export async function captureOnce(): Promise<CapturedFrame> {
  if (!isCapturing()) await startCapture()
  return grabFrame()
}

export function stopCapture(): void {
  activeStream?.getTracks().forEach((t) => t.stop())
  activeStream = null
  if (video) {
    video.srcObject = null
    video = null
  }
}
