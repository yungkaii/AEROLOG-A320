import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  MINOR_LOG_STATUSES,
  minorLogFormSchema,
  type MinorLogSearchParams,
} from '../types/minor-log'

const optionalDateSchema = z.preprocess(
  (val) => (val === '' || val === null ? undefined : val),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format').optional()
)

const minorSearchParamsSchema = z.object({
  query: z.string().max(300).optional().default(''),
  aircraftRegistration: z.string().max(20).optional().default('ALL'),
  status: z.enum(['ALL', ...MINOR_LOG_STATUSES]).optional().default('ALL'),
  startDate: optionalDateSchema,
  endDate: optionalDateSchema,
  limit: z
    .preprocess((v) => (typeof v === 'string' && v ? Number(v) : v), z.number().int().min(1).max(200).optional())
    .default(20),
  offset: z
    .preprocess((v) => (typeof v === 'string' && v ? Number(v) : v), z.number().int().min(0).optional())
    .default(0),
})

const serverMinorLogFormSchema = minorLogFormSchema.superRefine((data, ctx) => {
  let totalImagesLen = 0
  for (let i = 0; i < data.newImages.length; i++) {
    const img = data.newImages[i]
    if (img.url.startsWith('data:image/') && img.url.length > 3_200_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Foto ${i + 1} melebihi batas ukuran maksimum.`,
        path: ['newImages', i, 'url'],
      })
    }
    totalImagesLen += img.url.length
  }

  if (totalImagesLen > 3_800_000) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Total ukuran foto melebihi batas payload 3.8 MB. Kurangi jumlah foto dalam 1 kali simpan.',
      path: ['newImages'],
    })
  }
})

// 1. Stats
export const getMinorLogStatsFn = createServerFn({ method: 'GET' }).handler(async () => {
  const { requireAuth } = await import('./auth.server')
  requireAuth()
  const { getMinorLogStats } = await import('./minor-log-db')
  return getMinorLogStats()
})

// 2. Search & Filter
export const searchMinorLogsFn = createServerFn({ method: 'GET' })
  .validator((d: unknown) => minorSearchParamsSchema.parse(d))
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { searchMinorLogs } = await import('./minor-log-db')
    return searchMinorLogs(data as MinorLogSearchParams)
  })

// 3. Get By ID
export const getMinorLogByIdFn = createServerFn({ method: 'GET' })
  .validator((id: unknown) => z.string().min(1).max(100).parse(id))
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { getMinorLogById } = await import('./minor-log-db')
    return getMinorLogById(data)
  })

// 4. Create Minor Log
export const createMinorLogFn = createServerFn({ method: 'POST' })
  .validator((d: unknown) => serverMinorLogFormSchema.parse(d))
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { createMinorLog } = await import('./minor-log-db')
    return createMinorLog(data)
  })

// 5. Update Minor Log
export const updateMinorLogFn = createServerFn({ method: 'POST' })
  .validator((payload: unknown) =>
    z
      .object({
        id: z.string().min(1).max(100),
        data: serverMinorLogFormSchema,
      })
      .parse(payload)
  )
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { updateMinorLog } = await import('./minor-log-db')
    return updateMinorLog(data.id, data.data)
  })

// 6. Quick Status Update
export const updateMinorLogStatusFn = createServerFn({ method: 'POST' })
  .validator((payload: unknown) =>
    z
      .object({
        id: z.string().min(1).max(100),
        status: z.enum(MINOR_LOG_STATUSES),
      })
      .parse(payload)
  )
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { updateMinorLogStatus } = await import('./minor-log-db')
    return updateMinorLogStatus(data.id, data.status)
  })

// 7. Delete Minor Log
export const deleteMinorLogFn = createServerFn({ method: 'POST' })
  .validator((id: unknown) => z.string().min(1).max(100).parse(id))
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { deleteMinorLog } = await import('./minor-log-db')
    return deleteMinorLog(data)
  })

// 8. Init Chunked Video Media
export const initMinorVideoMediaFn = createServerFn({ method: 'POST' })
  .validator((payload: unknown) =>
    z
      .object({
        minorLogId: z.string().min(1).max(100),
        thumbnailUrl: z
          .string()
          .max(500_000)
          .refine(
            (v) => v.startsWith('data:image/'),
            'Thumbnail must be an image data URI'
          )
          .nullable()
          .optional(),
        caption: z.string().max(200).nullable().optional(),
        fileName: z.string().min(1).max(255),
        fileSize: z.number().int().positive().max(25 * 1024 * 1024),
        mimeType: z
          .string()
          .min(1)
          .max(100)
          .refine((v) => v.startsWith('video/'), 'Invalid video MIME type'),
        duration: z.number().int().nonnegative().nullable().optional(),
        chunkCount: z.number().int().min(1).max(25),
      })
      .parse(payload)
  )
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { initMinorVideoMedia } = await import('./minor-log-db')
    return initMinorVideoMedia(data)
  })

// 9. Upload Single Video Chunk (~1.8MB base64 max, safely under Vercel 4.5MB limit)
export const uploadMinorMediaChunkFn = createServerFn({ method: 'POST' })
  .validator((payload: unknown) =>
    z
      .object({
        mediaId: z.string().min(1).max(120),
        chunkIndex: z.number().int().min(0).max(25),
        data: z.string().min(1).max(2_600_000),
      })
      .parse(payload)
  )
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { uploadMinorMediaChunk } = await import('./minor-log-db')
    return uploadMinorMediaChunk(data)
  })

// 10. Fetch Single Video Chunk (for on-demand playback & download)
export const getMinorMediaChunkFn = createServerFn({ method: 'GET' })
  .validator((payload: unknown) =>
    z
      .object({
        mediaId: z.string().min(1).max(120),
        chunkIndex: z.preprocess(
          (v) => (typeof v === 'string' ? Number(v) : v),
          z.number().int().min(0).max(25)
        ),
      })
      .parse(payload)
  )
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { getMinorMediaChunk } = await import('./minor-log-db')
    return getMinorMediaChunk(data.mediaId, data.chunkIndex)
  })

// 11. Delete single media item (cleanup on aborted upload)
export const deleteMinorMediaFn = createServerFn({ method: 'POST' })
  .validator((mediaId: unknown) => z.string().min(1).max(120).parse(mediaId))
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { deleteMinorMedia } = await import('./minor-log-db')
    return deleteMinorMedia(data)
  })

// 12. Filter options
export const getMinorLogFilterOptionsFn = createServerFn({ method: 'GET' }).handler(async () => {
  const { requireAuth } = await import('./auth.server')
  requireAuth()
  const { getMinorLogFilterOptions } = await import('./minor-log-db')
  return getMinorLogFilterOptions()
})

// 13. Batched Export for PDF Backup
const exportMinorBatchSchema = minorSearchParamsSchema.extend({
  includeMedia: z
    .preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional())
    .default(true),
})

export const exportMinorLogsBatchFn = createServerFn({ method: 'GET' })
  .validator((d: unknown) => exportMinorBatchSchema.parse(d))
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { exportMinorLogsBatch } = await import('./minor-log-db')
    return exportMinorLogsBatch(data as MinorLogSearchParams & { includeMedia?: boolean })
  })
