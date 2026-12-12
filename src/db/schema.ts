import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

export const troubleshootingRecords = sqliteTable('troubleshooting_records', {
  id: text('id').primaryKey(),
  aircraftType: text('aircraft_type').notNull(),
  aircraftRegistration: text('aircraft_registration').notNull(),
  aircraftMSN: text('aircraft_msn'),
  effectivity: text('effectivity'),
  faultMessage: text('fault_message'),
  troubleshootingManual: text('troubleshooting_manual'),
  date: text('date').notNull(),
  ATAChapter: text('ata_chapter').notNull(),
  ATASection: text('ata_section'),
  defect: text('defect').notNull(),
  troubleshootingAction: text('troubleshooting_action'),
  finding: text('finding'),
  rectification: text('rectification'),
  result: text('result').notNull(),
  partNumber: text('part_number'),
  serialNumber: text('serial_number'),
  jobCardNumber: text('job_card_number'),
  workOrderNumber: text('work_order_number'),
  referenceDocument: text('reference_document'),
  technicianName: text('technician_name').notNull(),
  notes: text('notes'),
  isPinned: integer('is_pinned', { mode: 'boolean' }).notNull().default(false),
  tags: text('tags').notNull().default('[]'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const troubleshootingImages = sqliteTable('troubleshooting_images', {
  id: text('id').primaryKey(),
  recordId: text('record_id').notNull(),
  caption: text('caption').notNull(),
  url: text('url').notNull(),
  fileName: text('file_name'),
  fileSize: integer('file_size'),
  mimeType: text('mime_type'),
  createdAt: text('created_at').notNull(),
})

export const recentSearches = sqliteTable('recent_searches', {
  id: text('id').primaryKey(),
  query: text('query').notNull(),
  createdAt: text('created_at').notNull(),
})

export const minorLogs = sqliteTable('minor_logs', {
  id: text('id').primaryKey(),
  aircraftRegistration: text('aircraft_registration').notNull(),
  afmlNumber: text('afml_number').notNull(),
  status: text('status').notNull().default('OPEN'),
  trouble: text('trouble').notNull(),
  date: text('date').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const minorLogMedia = sqliteTable('minor_log_media', {
  id: text('id').primaryKey(),
  minorLogId: text('minor_log_id').notNull(),
  mediaType: text('media_type').notNull(), // 'image' | 'video'
  url: text('url'),
  thumbnailUrl: text('thumbnail_url'),
  caption: text('caption'),
  fileName: text('file_name'),
  fileSize: integer('file_size'),
  mimeType: text('mime_type'),
  duration: integer('duration'),
  chunkCount: integer('chunk_count').notNull().default(0),
  createdAt: text('created_at').notNull(),
})

export const minorLogMediaChunks = sqliteTable('minor_log_media_chunks', {
  id: text('id').primaryKey(),
  mediaId: text('media_id').notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  data: text('data').notNull(),
})

export type TroubleshootingRecord = typeof troubleshootingRecords.$inferSelect
export type NewTroubleshootingRecord = typeof troubleshootingRecords.$inferInsert
export type TroubleshootingImage = typeof troubleshootingImages.$inferSelect
export type NewTroubleshootingImage = typeof troubleshootingImages.$inferInsert
export type RecentSearch = typeof recentSearches.$inferSelect
export type MinorLogRecord = typeof minorLogs.$inferSelect
export type NewMinorLogRecord = typeof minorLogs.$inferInsert
export type MinorLogMediaRecord = typeof minorLogMedia.$inferSelect
export type NewMinorLogMediaRecord = typeof minorLogMedia.$inferInsert
export type MinorLogMediaChunkRecord = typeof minorLogMediaChunks.$inferSelect
