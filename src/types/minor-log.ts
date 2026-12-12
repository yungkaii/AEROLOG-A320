import { z } from 'zod'

export const MINOR_LOG_STATUSES = ['OPEN', 'REOPEN', 'CLOSED'] as const
export type MinorLogStatus = (typeof MINOR_LOG_STATUSES)[number]

export type MinorMediaType = 'image' | 'video'

export interface MinorLogMediaItem {
  id: string
  minorLogId?: string
  mediaType: MinorMediaType
  url?: string | null
  thumbnailUrl?: string | null
  caption?: string | null
  fileName?: string | null
  fileSize?: number | null
  mimeType?: string | null
  duration?: number | null
  chunkCount: number
  createdAt?: string
}

export interface MinorLogWithMedia {
  id: string
  aircraftRegistration: string
  afmlNumber: string
  status: MinorLogStatus
  trouble: string
  date: string
  createdAt: string
  updatedAt: string
  media: MinorLogMediaItem[]
}

export interface MinorLogSearchParams {
  query?: string
  aircraftRegistration?: string
  status?: 'ALL' | MinorLogStatus
  startDate?: string
  endDate?: string
  limit?: number
  offset?: number
}

export interface MinorLogStats {
  totalLogs: number
  openCount: number
  reopenCount: number
  closedCount: number
  recentLogs: MinorLogWithMedia[]
}

export const minorLogImageUploadSchema = z.object({
  id: z.string().min(1).max(100),
  url: z
    .string()
    .refine(
      (val) => val.startsWith('data:image/') || val.startsWith('https://'),
      'Image URL must be a valid image data URI or HTTPS URL'
    ),
  caption: z.string().max(200).optional().default(''),
  fileName: z.string().max(255).optional(),
  fileSize: z.number().int().nonnegative().optional(),
  mimeType: z.string().max(100).optional(),
})

export const minorLogFormSchema = z.object({
  aircraftRegistration: z
    .string()
    .min(2, 'Registrasi pesawat wajib diisi')
    .max(20, 'Registrasi maksimal 20 karakter')
    .transform((val) => val.trim().toUpperCase()),
  afmlNumber: z
    .string()
    .min(1, 'Nomor AFML wajib diisi')
    .max(80, 'Nomor AFML maksimal 80 karakter')
    .transform((val) => val.trim().toUpperCase()),
  status: z.enum(MINOR_LOG_STATUSES).default('OPEN'),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal tidak valid'),
  trouble: z
    .string()
    .min(3, 'Keterangan trouble singkat minimal 3 karakter')
    .max(2000, 'Keterangan trouble maksimal 2000 karakter')
    .transform((val) => val.trim()),
  existingMediaIds: z.array(z.string().min(1).max(100)).default([]),
  newImages: z.array(minorLogImageUploadSchema).max(12).default([]),
})

export type MinorLogFormPayload = z.infer<typeof minorLogFormSchema>

/**
 * Client-only staged video file waiting to be uploaded in safe chunks on submit.
 */
export interface PendingVideoUpload {
  localId: string
  file: File
  previewUrl: string
  thumbnailUrl: string | null
  caption: string
  fileName: string
  fileSize: number
  mimeType: string
  duration: number | null
}
