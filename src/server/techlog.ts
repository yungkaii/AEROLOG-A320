import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { troubleshootingFormSchema } from '../types/techlog'
import type { SearchFilterParams } from '../types/techlog'

// ── Zod schemas for server-side validation ───────────────────────────────────

/**
 * Normalizes empty strings or null to undefined and validates date format if present.
 */
const optionalDateSchema = z.preprocess(
  (val) => (val === '' || val === null ? undefined : val),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format').optional()
)

const optionalMonthYearSchema = z.preprocess(
  (val) => (val === '' || val === null ? undefined : val),
  z.string().regex(/^\d{4}-\d{2}$/, 'Invalid month-year format').optional()
)

/**
 * Validates search/filter parameters from client.
 * All fields are optional and bounded to prevent abuse.
 */
const searchParamsSchema = z.object({
  query: z.string().max(500).optional().default(''),
  aircraftRegistration: z.string().max(20).optional().default('ALL'),
  ATAChapter: z.string().max(10).optional().default('ALL'),
  startDate: optionalDateSchema,
  endDate: optionalDateSchema,
  monthYear: optionalMonthYearSchema,
  result: z.string().max(100).optional().default('ALL'),
  tag: z.string().max(50).optional().default('ALL'),
  pinnedOnly: z
    .preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional())
    .default(false),
  limit: z
    .preprocess((v) => (typeof v === 'string' && v ? Number(v) : v), z.number().int().min(1).max(200).optional())
    .default(15),
  offset: z
    .preprocess((v) => (typeof v === 'string' && v ? Number(v) : v), z.number().int().min(0).optional())
    .default(0),
})

/**
 * Full server-side form validation using the existing Zod schema.
 * Additional server-side constraints are applied here.
 */
const serverFormSchema = troubleshootingFormSchema.superRefine((data, ctx) => {
  let totalImagesLength = 0
  // Validate each image
  for (let i = 0; i < data.images.length; i++) {
    const img = data.images[i]
    // URL must be a data URI (base64 image) or a valid https URL
    const isDataUri = img.url.startsWith('data:image/')
    const isHttpsUrl = img.url.startsWith('https://')
    if (!isDataUri && !isHttpsUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Image ${i + 1}: URL must be a data URI (data:image/...) or HTTPS URL`,
        path: ['images', i, 'url'],
      })
    }
    // Limit individual data URI size: ~2.5MB base64 string
    if (isDataUri && img.url.length > 3_500_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Image ${i + 1}: file size exceeds maximum limit (~2.5MB). Please compress the image.`,
        path: ['images', i, 'url'],
      })
    }
    totalImagesLength += img.url.length

    // Caption must be reasonable length
    if (img.caption && img.caption.length > 200) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Image ${i + 1}: caption exceeds 200 characters`,
        path: ['images', i, 'caption'],
      })
    }
  }

  // Ensure total payload fits safely within Vercel's 4.5MB serverless limit
  if (totalImagesLength > 4_000_000) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Total size of attached photos exceeds the 4MB serverless payload limit. Please attach fewer or smaller photos.',
      path: ['images'],
    })
  }

  // Limit total images
  if (data.images.length > 20) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Maximum 20 images per record',
      path: ['images'],
    })
  }
})

// ── Server Functions ─────────────────────────────────────────────────────────

// 1. Dashboard Stats
export const getDashboardStatsFn = createServerFn({ method: 'GET' }).handler(async () => {
  const { requireAuth } = await import('./auth.server')
  requireAuth()
  const { getDashboardStats } = await import('./techlog-db')
  return getDashboardStats()
})

// 2. Search & Filter
export const searchRecordsFn = createServerFn({ method: 'GET' })
  .validator((d: unknown) => {
    return searchParamsSchema.parse(d)
  })
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { searchTroubleshootingRecords } = await import('./techlog-db')
    return searchTroubleshootingRecords(data as SearchFilterParams)
  })

// 3. Get By ID
export const getRecordByIdFn = createServerFn({ method: 'GET' })
  .validator((id: unknown) => {
    return z.string().min(1).max(100).parse(id)
  })
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { getTroubleshootingRecordById } = await import('./techlog-db')
    return getTroubleshootingRecordById(data)
  })

// 4. Create Record — MUTATING, requires auth
export const createRecordFn = createServerFn({ method: 'POST' })
  .validator((d: unknown) => {
    return serverFormSchema.parse(d)
  })
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { createTroubleshootingRecord } = await import('./techlog-db')
    return createTroubleshootingRecord(data)
  })

// 5. Update Record — MUTATING, requires auth
export const updateRecordFn = createServerFn({ method: 'POST' })
  .validator((payload: unknown) => {
    const schema = z.object({
      id: z.string().min(1).max(100),
      data: serverFormSchema,
    })
    return schema.parse(payload)
  })
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { updateTroubleshootingRecord } = await import('./techlog-db')
    return updateTroubleshootingRecord(data.id, data.data)
  })

// 6. Delete Record — MUTATING, requires auth
export const deleteRecordFn = createServerFn({ method: 'POST' })
  .validator((id: unknown) => {
    return z.string().min(1).max(100).parse(id)
  })
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { deleteTroubleshootingRecord } = await import('./techlog-db')
    return deleteTroubleshootingRecord(data)
  })

// 7. Toggle Pin — MUTATING, requires auth
export const togglePinFn = createServerFn({ method: 'POST' })
  .validator((id: unknown) => {
    return z.string().min(1).max(100).parse(id)
  })
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { togglePinTroubleshootingRecord } = await import('./techlog-db')
    return togglePinTroubleshootingRecord(data)
  })

// 8. Recent Searches
export const getRecentSearchesFn = createServerFn({ method: 'GET' }).handler(async () => {
  const { requireAuth } = await import('./auth.server')
  requireAuth()
  const { getRecentSearches } = await import('./techlog-db')
  return getRecentSearches()
})

export const clearRecentSearchesFn = createServerFn({ method: 'POST' }).handler(async () => {
  const { requireAuth } = await import('./auth.server')
  requireAuth()
  const { clearRecentSearches } = await import('./techlog-db')
  return clearRecentSearches()
})

// 9. Filter Options
export const getFilterOptionsFn = createServerFn({ method: 'GET' }).handler(async () => {
  const { requireAuth } = await import('./auth.server')
  requireAuth()
  const { getFilterOptions } = await import('./techlog-db')
  return getFilterOptions()
})

// 10. Batched Export for PDF Backup
const exportBatchSchema = searchParamsSchema.extend({
  includeImages: z
    .preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional())
    .default(false),
})

export const exportRecordsBatchFn = createServerFn({ method: 'GET' })
  .validator((d: unknown) => {
    return exportBatchSchema.parse(d)
  })
  .handler(async ({ data }) => {
    const { requireAuth } = await import('./auth.server')
    requireAuth()
    const { exportTroubleshootingRecordsBatch } = await import('./techlog-db')
    return exportTroubleshootingRecordsBatch(data as SearchFilterParams & { includeImages?: boolean })
  })
