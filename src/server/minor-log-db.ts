import { db, ensureDatabaseInitialized, client } from '../db/index'
import * as schema from '../db/schema'
import { eq, desc, and, or, like, sql } from 'drizzle-orm'
import type {
  MinorLogFormPayload,
  MinorLogMediaItem,
  MinorLogSearchParams,
  MinorLogStats,
  MinorLogStatus,
  MinorLogWithMedia,
  MinorMediaType,
} from '../types/minor-log'

function normalizeStatus(val: string | null | undefined): MinorLogStatus {
  if (val === 'REOPEN' || val === 'CLOSED') return val
  return 'OPEN'
}

async function attachMediaToMinorLogs(
  rows: schema.MinorLogRecord[],
  includeImageUrls = true
): Promise<MinorLogWithMedia[]> {
  if (rows.length === 0) return []

  const logIds = rows.map((r) => r.id)
  const mediaRows = await db
    .select()
    .from(schema.minorLogMedia)
    .where(
      sql`${schema.minorLogMedia.minorLogId} IN (${sql.join(
        logIds.map((id) => sql`${id}`),
        sql`, `
      )})`
    )

  const mediaMap = new Map<string, MinorLogMediaItem[]>()
  for (const m of mediaRows) {
    const list = mediaMap.get(m.minorLogId) || []
    list.push({
      id: m.id,
      minorLogId: m.minorLogId,
      mediaType: (m.mediaType === 'video' ? 'video' : 'image') as MinorMediaType,
      url: includeImageUrls ? m.url : null,
      thumbnailUrl: includeImageUrls ? m.thumbnailUrl : null,
      caption: m.caption,
      fileName: m.fileName,
      fileSize: m.fileSize,
      mimeType: m.mimeType,
      duration: m.duration,
      chunkCount: m.chunkCount,
      createdAt: m.createdAt,
    })
    mediaMap.set(m.minorLogId, list)
  }

  return rows.map((r) => ({
    id: r.id,
    aircraftRegistration: r.aircraftRegistration,
    afmlNumber: r.afmlNumber,
    status: normalizeStatus(r.status),
    trouble: r.trouble,
    date: r.date,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    media: mediaMap.get(r.id) || [],
  }))
}

function buildMinorLogConditions(params: MinorLogSearchParams) {
  const conditions = []

  if (params.query && params.query.trim()) {
    const words = params.query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 0)

    for (const word of words) {
      const w = `%${word}%`
      conditions.push(
        or(
          like(sql`lower(${schema.minorLogs.trouble})`, w),
          like(sql`lower(${schema.minorLogs.aircraftRegistration})`, w),
          like(sql`lower(${schema.minorLogs.afmlNumber})`, w),
          like(sql`lower(${schema.minorLogs.status})`, w)
        )
      )
    }
  }

  if (params.aircraftRegistration && params.aircraftRegistration !== 'ALL') {
    conditions.push(eq(schema.minorLogs.aircraftRegistration, params.aircraftRegistration))
  }

  if (params.status && params.status !== 'ALL') {
    conditions.push(eq(schema.minorLogs.status, params.status))
  }

  if (params.startDate) {
    conditions.push(sql`${schema.minorLogs.date} >= ${params.startDate}`)
  }

  if (params.endDate) {
    conditions.push(sql`${schema.minorLogs.date} <= ${params.endDate}`)
  }

  return conditions.length > 0 ? and(...conditions) : undefined
}

// 1. Stats
export async function getMinorLogStats(): Promise<MinorLogStats> {
  await ensureDatabaseInitialized()

  const countsRes = await client.execute(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'OPEN' THEN 1 ELSE 0 END) as open_count,
      SUM(CASE WHEN status = 'REOPEN' THEN 1 ELSE 0 END) as reopen_count,
      SUM(CASE WHEN status = 'CLOSED' THEN 1 ELSE 0 END) as closed_count
    FROM minor_logs;
  `)

  const row = countsRes.rows[0]
  const totalLogs = Number(row?.total ?? 0)
  const openCount = Number(row?.open_count ?? 0)
  const reopenCount = Number(row?.reopen_count ?? 0)
  const closedCount = Number(row?.closed_count ?? 0)

  const recentRows = await db
    .select()
    .from(schema.minorLogs)
    .orderBy(desc(schema.minorLogs.date), desc(schema.minorLogs.createdAt))
    .limit(4)

  const recentLogs = await attachMediaToMinorLogs(recentRows)

  return {
    totalLogs,
    openCount,
    reopenCount,
    closedCount,
    recentLogs,
  }
}

// 2. Search & Filter
export async function searchMinorLogs(params: MinorLogSearchParams): Promise<{
  logs: MinorLogWithMedia[]
  total: number
  statusCounts: { open: number; reopen: number; closed: number; all: number }
}> {
  await ensureDatabaseInitialized()

  const whereClause = buildMinorLogConditions(params)

  const countQuery = db.select({ count: sql<number>`count(*)` }).from(schema.minorLogs)
  if (whereClause) {
    countQuery.where(whereClause)
  }
  const countRes = await countQuery
  const total = Number(countRes[0]?.count ?? 0)

  // Global status counts for filter tabs
  const statusRes = await client.execute(`
    SELECT
      COUNT(*) as all_count,
      SUM(CASE WHEN status = 'OPEN' THEN 1 ELSE 0 END) as open_count,
      SUM(CASE WHEN status = 'REOPEN' THEN 1 ELSE 0 END) as reopen_count,
      SUM(CASE WHEN status = 'CLOSED' THEN 1 ELSE 0 END) as closed_count
    FROM minor_logs;
  `)
  const sr = statusRes.rows[0]
  const statusCounts = {
    all: Number(sr?.all_count ?? 0),
    open: Number(sr?.open_count ?? 0),
    reopen: Number(sr?.reopen_count ?? 0),
    closed: Number(sr?.closed_count ?? 0),
  }

  const limit = params.limit || 20
  const offset = params.offset || 0

  const query = db
    .select()
    .from(schema.minorLogs)
    .orderBy(desc(schema.minorLogs.date), desc(schema.minorLogs.createdAt))
    .limit(limit)
    .offset(offset)

  if (whereClause) {
    query.where(whereClause)
  }

  const rows = await query
  const logs = await attachMediaToMinorLogs(rows)

  return { logs, total, statusCounts }
}

// 3. Get by ID
export async function getMinorLogById(id: string): Promise<MinorLogWithMedia | null> {
  await ensureDatabaseInitialized()

  const rows = await db
    .select()
    .from(schema.minorLogs)
    .where(eq(schema.minorLogs.id, id))
    .limit(1)

  if (rows.length === 0) return null

  const [full] = await attachMediaToMinorLogs(rows)
  return full
}

// 4. Create Minor Log (record + inline compressed images; videos follow via chunked upload)
export async function createMinorLog(data: MinorLogFormPayload): Promise<MinorLogWithMedia> {
  await ensureDatabaseInitialized()

  const id = `ml_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
  const now = new Date().toISOString()

  await db.insert(schema.minorLogs).values({
    id,
    aircraftRegistration: data.aircraftRegistration.toUpperCase(),
    afmlNumber: data.afmlNumber.toUpperCase(),
    status: data.status,
    trouble: data.trouble,
    date: data.date,
    createdAt: now,
    updatedAt: now,
  })

  if (data.newImages && data.newImages.length > 0) {
    for (const img of data.newImages) {
      await db.insert(schema.minorLogMedia).values({
        id: img.id || `mm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        minorLogId: id,
        mediaType: 'image',
        url: img.url,
        thumbnailUrl: null,
        caption: img.caption || null,
        fileName: img.fileName || null,
        fileSize: img.fileSize ?? null,
        mimeType: img.mimeType || 'image/jpeg',
        duration: null,
        chunkCount: 0,
        createdAt: now,
      })
    }
  }

  const created = await getMinorLogById(id)
  return created!
}

// 5. Update Minor Log (safe media sync: preserves existing photos & chunked videos!)
export async function updateMinorLog(
  id: string,
  data: MinorLogFormPayload
): Promise<MinorLogWithMedia> {
  await ensureDatabaseInitialized()

  const now = new Date().toISOString()

  await db
    .update(schema.minorLogs)
    .set({
      aircraftRegistration: data.aircraftRegistration.toUpperCase(),
      afmlNumber: data.afmlNumber.toUpperCase(),
      status: data.status,
      trouble: data.trouble,
      date: data.date,
      updatedAt: now,
    })
    .where(eq(schema.minorLogs.id, id))

  // Remove only media items that the user explicitly deleted
  const existingMedia = await db
    .select({ id: schema.minorLogMedia.id })
    .from(schema.minorLogMedia)
    .where(eq(schema.minorLogMedia.minorLogId, id))

  const keepSet = new Set(data.existingMediaIds || [])
  const idsToDelete = existingMedia.map((m) => m.id).filter((mid) => !keepSet.has(mid))

  for (const mediaId of idsToDelete) {
    await deleteMinorMedia(mediaId)
  }

  // Insert newly added inline images
  if (data.newImages && data.newImages.length > 0) {
    for (const img of data.newImages) {
      await db.insert(schema.minorLogMedia).values({
        id: img.id || `mm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        minorLogId: id,
        mediaType: 'image',
        url: img.url,
        thumbnailUrl: null,
        caption: img.caption || null,
        fileName: img.fileName || null,
        fileSize: img.fileSize ?? null,
        mimeType: img.mimeType || 'image/jpeg',
        duration: null,
        chunkCount: 0,
        createdAt: now,
      })
    }
  }

  const updated = await getMinorLogById(id)
  return updated!
}

// 6. Quick Status Update (OPEN / REOPEN / CLOSED)
export async function updateMinorLogStatus(
  id: string,
  status: MinorLogStatus
): Promise<MinorLogStatus> {
  await ensureDatabaseInitialized()
  await db
    .update(schema.minorLogs)
    .set({ status, updatedAt: new Date().toISOString() })
    .where(eq(schema.minorLogs.id, id))
  return status
}

// 7. Delete Minor Log + all its media & video chunks
export async function deleteMinorLog(id: string): Promise<boolean> {
  await ensureDatabaseInitialized()

  const mediaRows = await db
    .select({ id: schema.minorLogMedia.id })
    .from(schema.minorLogMedia)
    .where(eq(schema.minorLogMedia.minorLogId, id))

  for (const m of mediaRows) {
    await db.delete(schema.minorLogMediaChunks).where(eq(schema.minorLogMediaChunks.mediaId, m.id))
  }
  await db.delete(schema.minorLogMedia).where(eq(schema.minorLogMedia.minorLogId, id))
  await db.delete(schema.minorLogs).where(eq(schema.minorLogs.id, id))
  return true
}

// 8. Chunked Video Media Operations
export async function initMinorVideoMedia(payload: {
  minorLogId: string
  thumbnailUrl?: string | null
  caption?: string | null
  fileName: string
  fileSize: number
  mimeType: string
  duration?: number | null
  chunkCount: number
}): Promise<{ id: string }> {
  await ensureDatabaseInitialized()

  // Verify parent minor log exists
  const parent = await db
    .select({ id: schema.minorLogs.id })
    .from(schema.minorLogs)
    .where(eq(schema.minorLogs.id, payload.minorLogId))
    .limit(1)

  if (parent.length === 0) {
    throw new Error('Minor log record not found')
  }

  const id = `mm_vid_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
  const now = new Date().toISOString()

  await db.insert(schema.minorLogMedia).values({
    id,
    minorLogId: payload.minorLogId,
    mediaType: 'video',
    url: null,
    thumbnailUrl: payload.thumbnailUrl || null,
    caption: payload.caption || null,
    fileName: payload.fileName,
    fileSize: payload.fileSize,
    mimeType: payload.mimeType,
    duration: payload.duration ?? null,
    chunkCount: payload.chunkCount,
    createdAt: now,
  })

  return { id }
}

export async function uploadMinorMediaChunk(payload: {
  mediaId: string
  chunkIndex: number
  data: string
}): Promise<{ ok: boolean }> {
  await ensureDatabaseInitialized()

  const chunkId = `${payload.mediaId}_chunk_${payload.chunkIndex}`
  await db
    .insert(schema.minorLogMediaChunks)
    .values({
      id: chunkId,
      mediaId: payload.mediaId,
      chunkIndex: payload.chunkIndex,
      data: payload.data,
    })
    .onConflictDoUpdate({
      target: schema.minorLogMediaChunks.id,
      set: { data: payload.data },
    })

  return { ok: true }
}

export async function getMinorMediaChunk(
  mediaId: string,
  chunkIndex: number
): Promise<{ data: string }> {
  await ensureDatabaseInitialized()

  const rows = await db
    .select({ data: schema.minorLogMediaChunks.data })
    .from(schema.minorLogMediaChunks)
    .where(
      and(
        eq(schema.minorLogMediaChunks.mediaId, mediaId),
        eq(schema.minorLogMediaChunks.chunkIndex, chunkIndex)
      )
    )
    .limit(1)

  if (rows.length === 0) {
    throw new Error(`Video chunk ${chunkIndex} not found`)
  }

  return { data: rows[0].data }
}

export async function deleteMinorMedia(mediaId: string): Promise<boolean> {
  await ensureDatabaseInitialized()
  await db.delete(schema.minorLogMediaChunks).where(eq(schema.minorLogMediaChunks.mediaId, mediaId))
  await db.delete(schema.minorLogMedia).where(eq(schema.minorLogMedia.id, mediaId))
  return true
}

// 9. Distinct filter options
export async function getMinorLogFilterOptions(): Promise<{ registrations: string[] }> {
  await ensureDatabaseInitialized()
  const regRows = await client.execute(
    'SELECT DISTINCT aircraft_registration FROM minor_logs ORDER BY aircraft_registration ASC;'
  )
  return {
    registrations: regRows.rows.map((r) => String(r.aircraft_registration)),
  }
}

// 10. Safe Batched Export for PDF Backup
export async function exportMinorLogsBatch(
  params: MinorLogSearchParams & { includeMedia?: boolean }
): Promise<{
  logs: MinorLogWithMedia[]
  total: number
  nextOffset: number | null
}> {
  await ensureDatabaseInitialized()

  const includeMedia = Boolean(params.includeMedia)
  const whereClause = buildMinorLogConditions(params)

  const countQuery = db.select({ count: sql<number>`count(*)` }).from(schema.minorLogs)
  if (whereClause) {
    countQuery.where(whereClause)
  }
  const countRes = await countQuery
  const total = Number(countRes[0]?.count ?? 0)

  const offset = params.offset || 0
  if (total === 0 || offset >= total) {
    return { logs: [], total, nextOffset: null }
  }

  const maxBatchLimit = includeMedia ? 10 : 100
  const limit = Math.min(Math.max(1, params.limit || maxBatchLimit), maxBatchLimit)

  const query = db
    .select()
    .from(schema.minorLogs)
    .orderBy(desc(schema.minorLogs.date), desc(schema.minorLogs.createdAt))
    .limit(limit)
    .offset(offset)

  if (whereClause) {
    query.where(whereClause)
  }

  const rows = await query
  if (rows.length === 0) {
    return { logs: [], total, nextOffset: null }
  }

  const fullLogs = await attachMediaToMinorLogs(rows, includeMedia)
  if (!includeMedia) {
    const nextOffset = offset + fullLogs.length < total ? offset + fullLogs.length : null
    return { logs: fullLogs, total, nextOffset }
  }

  // Cap payload safely below ~2.8MB for Vercel serverless
  const MAX_PAYLOAD_BYTES = 2_800_000
  const safeBatch: MinorLogWithMedia[] = []
  let estimatedBytes = 0

  for (const log of fullLogs) {
    const logSize =
      1024 +
      log.media.reduce(
        (acc, m) => acc + (m.url?.length || 0) + (m.thumbnailUrl?.length || 0) + 128,
        0
      )
    if (safeBatch.length > 0 && estimatedBytes + logSize > MAX_PAYLOAD_BYTES) {
      break
    }
    safeBatch.push(log)
    estimatedBytes += logSize
  }

  const nextOffset = offset + safeBatch.length < total ? offset + safeBatch.length : null
  return { logs: safeBatch, total, nextOffset }
}
