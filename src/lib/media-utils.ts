// Safe chunk size (~1.35 MB raw -> ~1.8 MB base64, comfortably below Vercel's 4.5 MB serverless limit)
export const VIDEO_CHUNK_SIZE_BYTES = 1_350_000
export const MAX_VIDEO_FILE_SIZE_BYTES = 20 * 1024 * 1024 // 20 MB per video clip

const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm', '.m4v', '.3gp', '.ogv']
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.heic']

export function isVideoFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return true
  const lower = file.name.toLowerCase()
  return VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true
  const lower = file.name.toLowerCase()
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export function inferVideoMimeType(file: File): string {
  if (file.type && file.type.startsWith('video/')) return file.type
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.webm')) return 'video/webm'
  if (lower.endsWith('.mov')) return 'video/quicktime'
  if (lower.endsWith('.m4v')) return 'video/x-m4v'
  if (lower.endsWith('.3gp')) return 'video/3gpp'
  return 'video/mp4'
}

export function formatDuration(seconds?: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.round(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export interface ExtractedVideoMeta {
  duration: number | null
  thumbnailUrl: string | null
}

/**
 * Extracts duration and a lightweight JPEG poster thumbnail (~20-40KB) from a local video File.
 * Falls back gracefully if the browser cannot decode the video codec (e.g., HEVC on desktop Chrome).
 */
export async function extractVideoMetadata(file: File): Promise<ExtractedVideoMeta> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { duration: null, thumbnailUrl: null }
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    let settled = false

    const finish = (result: ExtractedVideoMeta) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.pause()
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(objectUrl)
      resolve(result)
    }

    const timer = setTimeout(() => {
      finish({
        duration: Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : null,
        thumbnailUrl: null,
      })
    }, 4500)

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : null
      // Seek slightly into the video for a meaningful frame
      const seekTarget = dur && dur > 1 ? Math.min(0.4, dur * 0.2) : 0
      try {
        video.currentTime = seekTarget
      } catch {
        finish({ duration: dur, thumbnailUrl: null })
      }
    }

    video.onseeked = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : null
      try {
        const vw = video.videoWidth || 640
        const vh = video.videoHeight || 360
        const maxDim = 560
        const scale = Math.min(1, maxDim / Math.max(vw, vh))
        const cw = Math.max(1, Math.round(vw * scale))
        const ch = Math.max(1, Math.round(vh * scale))

        const canvas = document.createElement('canvas')
        canvas.width = cw
        canvas.height = ch
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finish({ duration: dur, thumbnailUrl: null })
          return
        }
        ctx.drawImage(video, 0, 0, cw, ch)
        const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.72)
        finish({ duration: dur, thumbnailUrl })
      } catch {
        finish({ duration: dur, thumbnailUrl: null })
      }
    }

    video.onerror = () => finish({ duration: null, thumbnailUrl: null })
    video.src = objectUrl
  })
}

/**
 * Converts a Blob/File slice into raw base64 string (without data URI prefix).
 */
export function blobSliceToBase64(slice: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read media chunk'))
    reader.onload = () => {
      const result = String(reader.result || '')
      const commaIdx = result.indexOf(',')
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result)
    }
    reader.readAsDataURL(slice)
  })
}

/**
 * Decodes raw base64 string into Uint8Array for in-browser Blob reassembly.
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64)
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

// Session-scoped cache of reassembled video Blob URLs so replaying a video is instant
const videoBlobCache = new Map<string, string>()

export function getCachedVideoBlobUrl(mediaId: string): string | null {
  return videoBlobCache.get(mediaId) || null
}

/**
 * Fetches chunked video slices sequentially and reassembles into a playable Blob URL.
 */
export async function loadChunkedVideoBlobUrl(
  mediaId: string,
  chunkCount: number,
  mimeType: string,
  fetchChunk: (chunkIndex: number) => Promise<string>,
  onProgress?: (loadedChunks: number, totalChunks: number) => void
): Promise<string> {
  const cached = videoBlobCache.get(mediaId)
  if (cached) {
    onProgress?.(chunkCount, chunkCount)
    return cached
  }

  const total = Math.max(1, chunkCount)
  const parts: BlobPart[] = []

  for (let idx = 0; idx < total; idx++) {
    const base64 = await fetchChunk(idx)
    const bytes = base64ToUint8Array(base64)
    parts.push(bytes.buffer as ArrayBuffer)
    onProgress?.(idx + 1, total)
  }

  const blob = new Blob(parts, { type: mimeType || 'video/mp4' })
  const url = URL.createObjectURL(blob)
  videoBlobCache.set(mediaId, url)
  return url
}
