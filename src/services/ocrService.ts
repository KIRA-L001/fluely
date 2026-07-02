// src/services/ocrService.ts
//
// OCR text extraction from screenshots using tesseract.js. A single worker is
// created lazily and reused across calls to avoid the expensive init cost, and
// torn down when idle for a while to free memory.

import Tesseract, { createWorker, Worker } from "tesseract.js"
import { logger } from "../lib/logger"

let workerPromise: Promise<Worker> | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null
const IDLE_MS = 60_000

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    logger.info("ocr", "Initializing Tesseract worker")
    workerPromise = createWorker("eng")
  }
  return workerPromise
}

function scheduleTeardown() {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = setTimeout(async () => {
    if (workerPromise) {
      try {
        const w = await workerPromise
        await w.terminate()
        logger.info("ocr", "Tesseract worker terminated (idle)")
      } catch {
        /* ignore */
      }
      workerPromise = null
    }
  }, IDLE_MS)
}

/**
 * Extract text from an image (data URL or base64 or Blob).
 * Returns trimmed recognized text, or "" if nothing recognizable.
 */
export async function extractText(image: string | Blob): Promise<string> {
  try {
    const worker = await getWorker()
    const {
      data: { text }
    } = await worker.recognize(image as Tesseract.ImageLike)
    scheduleTeardown()
    return text.trim()
  } catch (err) {
    logger.error("ocr", "recognize failed", err)
    return ""
  }
}
