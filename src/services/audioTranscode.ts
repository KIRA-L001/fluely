// src/services/audioTranscode.ts
//
// Gemini (and most providers) reject WebM/Opus audio, which is exactly what
// MediaRecorder produces in Chromium/Electron. This module decodes the recorded
// blob with the Web Audio API and re-encodes it as a 16-bit PCM WAV (mono,
// 16 kHz), a format Gemini accepts. No native/ffmpeg dependency required.

const TARGET_SAMPLE_RATE = 16_000

export interface TranscodedAudio {
  /** base64 (no data: prefix) */
  base64: string
  mimeType: "audio/wav"
  durationMs: number
}

/** Decode an arbitrary audio Blob into a mono Float32 PCM buffer + sample rate. */
async function decodeToMono(blob: Blob): Promise<{ samples: Float32Array; sampleRate: number }> {
  const arrayBuffer = await blob.arrayBuffer()
  // OfflineAudioContext isn't needed just to decode; a regular context works and
  // we close it right after to free resources.
  const AudioCtx: typeof AudioContext =
    window.AudioContext || (window as any).webkitAudioContext
  const ctx = new AudioCtx()
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0))
    // Downmix to mono by averaging channels.
    const { numberOfChannels, length, sampleRate } = decoded
    const mono = new Float32Array(length)
    for (let ch = 0; ch < numberOfChannels; ch++) {
      const data = decoded.getChannelData(ch)
      for (let i = 0; i < length; i++) mono[i] += data[i] / numberOfChannels
    }
    return { samples: mono, sampleRate }
  } finally {
    // Some browsers keep the context "running"; closing avoids leaks.
    ctx.close().catch(() => {})
  }
}

/** Simple linear resampler to the target sample rate. */
function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return samples
  const ratio = from / to
  const newLength = Math.round(samples.length / ratio)
  const result = new Float32Array(newLength)
  for (let i = 0; i < newLength; i++) {
    const idx = i * ratio
    const i0 = Math.floor(idx)
    const i1 = Math.min(i0 + 1, samples.length - 1)
    const frac = idx - i0
    result[i] = samples[i0] * (1 - frac) + samples[i1] * frac
  }
  return result
}

/** Encode mono Float32 PCM into a 16-bit WAV file (ArrayBuffer). */
function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i))
  }

  const dataSize = samples.length * 2
  writeString(0, "RIFF")
  view.setUint32(4, 36 + dataSize, true)
  writeString(8, "WAVE")
  writeString(12, "fmt ")
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // audio format = PCM
  view.setUint16(22, 1, true) // channels = mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeString(36, "data")
  view.setUint32(40, dataSize, true)

  // Clamp and write 16-bit samples.
  let offset = 44
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    offset += 2
  }
  return buffer
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk) as unknown as number[])
  }
  return btoa(binary)
}

/** Public API: recorded blob -> WAV base64 ready for Gemini. */
export async function transcodeToWav(blob: Blob): Promise<TranscodedAudio> {
  const { samples, sampleRate } = await decodeToMono(blob)
  const resampled = resample(samples, sampleRate, TARGET_SAMPLE_RATE)
  const wav = encodeWav(resampled, TARGET_SAMPLE_RATE)
  return {
    base64: arrayBufferToBase64(wav),
    mimeType: "audio/wav",
    durationMs: Math.round((resampled.length / TARGET_SAMPLE_RATE) * 1000)
  }
}
