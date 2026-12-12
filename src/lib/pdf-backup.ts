import { exportRecordsBatchFn } from '../server/techlog'
import { A320_ATA_CHAPTERS } from './a320-data'
import type { SearchFilterParams, TroubleshootingRecordWithImages } from '../types/techlog'
import type jsPDF from 'jspdf'

export type PdfBackupMode = 'detailed' | 'summary'

export interface PdfBackupProgress {
  phase: 'fetching' | 'rendering' | 'images' | 'saving'
  current: number
  total: number
  message: string
}

export interface PdfBackupOptions {
  filters?: SearchFilterParams
  mode: PdfBackupMode
  includeImages: boolean
  scopeLabel?: string
  onProgress?: (progress: PdfBackupProgress) => void
  signal?: AbortSignal
}

export interface PdfBackupResult {
  fileName: string
  recordCount: number
  pageCount: number
}

// Color palette matching AEROLOG A320 aviation technical blueprint theme
const COLORS = {
  navy: [15, 23, 42] as [number, number, number],
  slateDark: [30, 41, 59] as [number, number, number],
  slateText: [51, 65, 85] as [number, number, number],
  slateMuted: [100, 116, 139] as [number, number, number],
  border: [203, 213, 225] as [number, number, number],
  lightBg: [248, 250, 252] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  amber: [217, 119, 6] as [number, number, number],
  amberBright: [245, 158, 11] as [number, number, number],
  amberTint: [255, 251, 235] as [number, number, number],
  amberBorder: [252, 211, 77] as [number, number, number],
  emerald: [5, 150, 105] as [number, number, number],
  emeraldTint: [236, 253, 245] as [number, number, number],
  emeraldBorder: [110, 231, 183] as [number, number, number],
}

/**
 * Normalizes text for standard jsPDF WinAnsiEncoding fonts so special symbols
 * never render as garbled glyphs.
 */
function sanitizeText(value: string | null | undefined, fallback = '—'): string {
  if (!value || !value.trim()) return fallback
  return value
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[✓✔]/g, '[OK]')
    .replace(/[✗✘]/g, '[X]')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/Ω/g, 'Ohm')
    .replace(/μ/g, 'u')
    .replace(/±/g, '+/-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[★☆]/g, '*')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    // Strip characters outside printable Latin-1 / WinAnsi safe range (keep newlines & tabs)
    .replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, '')
    .trim() || fallback
}

function getAtaTitle(chapter: string): string {
  const found = A320_ATA_CHAPTERS.find((a) => a.chapter === chapter)
  return found ? found.title : `ATA ${chapter}`
}

function formatDateDisplay(dateStr: string): string {
  try {
    const d = new Date(dateStr)
    if (Number.isNaN(d.getTime())) return dateStr
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return dateStr
  }
}

function formatDateTimeDisplay(dateStr: string): string {
  try {
    const d = new Date(dateStr)
    if (Number.isNaN(d.getTime())) return dateStr
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return dateStr
  }
}

function formatFileTimestamp(date = new Date()): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const min = String(date.getMinutes()).padStart(2, '0')
  return `${yyyy}${mm}${dd}_${hh}${min}`
}

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('PDF backup cancelled by user.', 'AbortError')
  }
}

interface RasterizedImage {
  dataUrl: string
  width: number
  height: number
}

/**
 * Converts any browser-supported image URL (JPEG, PNG, WebP, SVG data URI, or HTTPS)
 * into a compressed JPEG Data URL with natural dimensions for reliable jsPDF embedding.
 */
async function rasterizeImageForPdf(url: string): Promise<RasterizedImage | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  if (!url) return null

  return new Promise((resolve) => {
    const img = new Image()
    let settled = false

    const finish = (result: RasterizedImage | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const timer = setTimeout(() => finish(null), 8000)

    if (url.startsWith('https://') || url.startsWith('http://')) {
      img.crossOrigin = 'anonymous'
    }

    img.onload = () => {
      try {
        const naturalW = img.naturalWidth || img.width || 800
        const naturalH = img.naturalHeight || img.height || 500
        const maxDim = 1100
        const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH))
        const targetW = Math.max(1, Math.round(naturalW * scale))
        const targetH = Math.max(1, Math.round(naturalH * scale))

        const canvas = document.createElement('canvas')
        canvas.width = targetW
        canvas.height = targetH
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finish(null)
          return
        }

        // White fallback background for transparent PNGs
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, targetW, targetH)
        ctx.drawImage(img, 0, 0, targetW, targetH)

        const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
        finish({ dataUrl, width: targetW, height: targetH })
      } catch {
        finish(null)
      }
    }

    img.onerror = () => finish(null)
    img.src = url
  })
}

/**
 * Adds uniform running headers and footers across pages.
 */
function applyRunningHeadersAndFooters(
  doc: jsPDF,
  opts: {
    skipHeaderOnFirstPage?: boolean
    headerRightText: string
    generatedAt: string
  }
) {
  const totalPages = doc.getNumberOfPages()
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const marginX = 14

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page)

    // Running header (skip on cover page if requested)
    if (!(opts.skipHeaderOnFirstPage && page === 1)) {
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(7.5)
      doc.setTextColor(...COLORS.navy)
      doc.text('AEROLOG A320 // TROUBLESHOOTING LOGBOOK BACKUP', marginX, 9.5)

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7.5)
      doc.setTextColor(...COLORS.slateMuted)
      doc.text(sanitizeText(opts.headerRightText, ''), pageWidth - marginX, 9.5, { align: 'right' })

      doc.setDrawColor(...COLORS.amberBright)
      doc.setLineWidth(0.5)
      doc.line(marginX, 11.5, pageWidth - marginX, 11.5)
    }

    // Running footer
    const footerY = pageHeight - 8
    doc.setDrawColor(...COLORS.border)
    doc.setLineWidth(0.3)
    doc.line(marginX, footerY - 3.5, pageWidth - marginX, footerY - 3.5)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...COLORS.slateMuted)
    doc.text(
      `GENERATED: ${opts.generatedAt}  |  PERSONAL REFERENCE ARCHIVE — VERIFY AGAINST APPROVED AMM / TSM`,
      marginX,
      footerY
    )

    doc.setFont('helvetica', 'bold')
    doc.setTextColor(...COLORS.navy)
    doc.text(`PAGE ${page} OF ${totalPages}`, pageWidth - marginX, footerY, { align: 'right' })
  }
}

/**
 * Draws a multi-line labeled callout box that gracefully splits across pages if content is very long.
 */
function drawTechnicalTextBox(
  doc: jsPDF,
  opts: {
    label: string
    text: string
    y: number
    marginX: number
    contentWidth: number
    accentColor: [number, number, number]
    fillColor: [number, number, number]
    borderColor: [number, number, number]
    labelColor?: [number, number, number]
    boldText?: boolean
  }
): number {
  const pageHeight = doc.internal.pageSize.getHeight()
  const bottomLimit = pageHeight - 16
  const topStart = 17
  const lineHeight = 4.2
  const padX = 4
  const padY = 3

  doc.setFont('helvetica', opts.boldText ? 'bold' : 'normal')
  doc.setFontSize(8.5)
  const wrappedLines = doc.splitTextToSize(sanitizeText(opts.text), opts.contentWidth - padX * 2 - 2) as string[]

  let y = opts.y
  // Ensure header + at least 2 lines fit on current page
  const minNeeded = 12 + Math.min(wrappedLines.length, 2) * lineHeight
  if (y + minNeeded > bottomLimit) {
    doc.addPage()
    y = topStart
  }

  let lineIndex = 0
  let isContinuation = false

  while (lineIndex < wrappedLines.length) {
    if (isContinuation) {
      doc.addPage()
      y = topStart
    }

    const headerHeight = 5.5
    const availableForLines = bottomLimit - y - headerHeight - padY * 2
    const maxLinesHere = Math.max(1, Math.floor(availableForLines / lineHeight))
    const chunk = wrappedLines.slice(lineIndex, lineIndex + maxLinesHere)
    const boxHeight = headerHeight + chunk.length * lineHeight + padY * 2 - 1

    // Background box
    doc.setFillColor(...opts.fillColor)
    doc.setDrawColor(...opts.borderColor)
    doc.setLineWidth(0.3)
    doc.rect(opts.marginX, y, opts.contentWidth, boxHeight, 'FD')

    // Left accent bar
    doc.setFillColor(...opts.accentColor)
    doc.rect(opts.marginX, y, 1.8, boxHeight, 'F')

    // Label
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7)
    doc.setTextColor(...(opts.labelColor || opts.accentColor))
    const labelText = isContinuation ? `${opts.label} (CONT.)` : opts.label
    doc.text(labelText, opts.marginX + padX + 1, y + padY + 2)

    // Body text
    doc.setFont('helvetica', opts.boldText ? 'bold' : 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...COLORS.navy)
    let textY = y + padY + headerHeight + 1.5
    for (const line of chunk) {
      doc.text(line, opts.marginX + padX + 1, textY)
      textY += lineHeight
    }

    y += boxHeight + 3.5
    lineIndex += chunk.length
    isContinuation = true
  }

  return y
}

/**
 * Renders a single full detailed A4 Portrait Technical Maintenance Log Sheet onto the current page.
 */
async function renderDetailedRecordSheet(
  doc: jsPDF,
  autoTable: typeof import('jspdf-autotable').default,
  record: TroubleshootingRecordWithImages,
  opts: {
    entryIndex?: number
    totalEntries?: number
    includeImages: boolean
    storedImageCount?: number
    signal?: AbortSignal
    onImageProgress?: (imgIdx: number, imgTotal: number) => void
  }
) {
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const marginX = 14
  const contentWidth = pageWidth - marginX * 2
  const bottomLimit = pageHeight - 16
  let y = 16

  const ataTitle = getAtaTitle(record.ATAChapter)

  // 1. Record Header Banner
  doc.setFillColor(...COLORS.navy)
  doc.rect(marginX, y, contentWidth, 16, 'F')

  // Left amber vertical stripe
  doc.setFillColor(...COLORS.amberBright)
  doc.rect(marginX, y, 2.5, 16, 'F')

  // Entry index & registration
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...COLORS.white)
  const indexPrefix =
    opts.entryIndex != null && opts.totalEntries != null
      ? `#${String(opts.entryIndex).padStart(3, '0')}/${String(opts.totalEntries).padStart(3, '0')}  |  `
      : ''
  const pinMarker = record.isPinned ? ' [PINNED]' : ''
  doc.text(
    sanitizeText(`${indexPrefix}${record.aircraftRegistration}${pinMarker}`),
    marginX + 6,
    y + 6.8
  )

  // Subtitle: ATA Chapter + Aircraft Type
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(203, 213, 225)
  const ataLabel = `ATA ${record.ATAChapter}${record.ATASection ? ` (${record.ATASection})` : ''} — ${ataTitle}`
  doc.text(sanitizeText(`${record.aircraftType}  |  ${ataLabel}`), marginX + 6, y + 12.6)

  // Right side: Date & Result status pill
  const resultText = sanitizeText(record.result).toUpperCase()
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  const pillW = Math.min(68, Math.max(30, doc.getTextWidth(resultText) + 6))
  const pillX = marginX + contentWidth - pillW - 3
  doc.setFillColor(...COLORS.emerald)
  doc.roundedRect(pillX, y + 2.8, pillW, 5.5, 1, 1, 'F')
  doc.setTextColor(...COLORS.white)
  doc.text(doc.splitTextToSize(resultText, pillW - 3)[0] || resultText, pillX + pillW / 2, y + 6.5, {
    align: 'center',
  })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(251, 191, 36)
  doc.text(`DATE: ${formatDateDisplay(record.date)}`, marginX + contentWidth - 3, y + 12.8, {
    align: 'right',
  })

  y += 19.5

  // 2. Defect Symptom Box
  y = drawTechnicalTextBox(doc, {
    label: '// DEFECT SYMPTOM / LOG ENTRY',
    text: record.defect,
    y,
    marginX,
    contentWidth,
    accentColor: COLORS.navy,
    fillColor: COLORS.lightBg,
    borderColor: COLORS.border,
    labelColor: COLORS.slateMuted,
    boldText: true,
  })

  // 3. Aircraft Telemetry & Job Trace Grid (via autoTable)
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: { top: 2, right: 3, bottom: 2, left: 3 },
      lineColor: COLORS.border,
      lineWidth: 0.25,
      textColor: COLORS.navy,
      valign: 'middle',
    },
    headStyles: {
      fillColor: COLORS.slateDark,
      textColor: COLORS.white,
      fontStyle: 'bold',
      fontSize: 7,
      cellPadding: { top: 1.8, right: 3, bottom: 1.8, left: 3 },
    },
    columnStyles: {
      0: { fontStyle: 'bold', textColor: COLORS.slateMuted, fillColor: COLORS.lightBg, cellWidth: 27 },
      1: { cellWidth: contentWidth / 2 - 27 },
      2: { fontStyle: 'bold', textColor: COLORS.slateMuted, fillColor: COLORS.lightBg, cellWidth: 27 },
      3: { cellWidth: contentWidth / 2 - 27 },
    },
    head: [['AIRCRAFT TELEMETRY', '', 'JOB & SYSTEM TRACE', '']],
    body: [
      [
        'REGISTRATION',
        sanitizeText(record.aircraftRegistration),
        'DATE',
        formatDateDisplay(record.date),
      ],
      [
        'AIRCRAFT TYPE',
        sanitizeText(record.aircraftType),
        'ATA CHAPTER',
        sanitizeText(`ATA ${record.ATAChapter}${record.ATASection ? ` / ${record.ATASection}` : ''} (${ataTitle})`),
      ],
      [
        'MSN / EFF',
        sanitizeText(
          `${record.aircraftMSN || '—'}  |  EFF: ${record.effectivity || '—'}`
        ),
        'ECAM / FAULT',
        sanitizeText(record.faultMessage),
      ],
      [
        'JOB CARD',
        sanitizeText(record.jobCardNumber),
        'TSM MANUAL',
        sanitizeText(record.troubleshootingManual),
      ],
      [
        'WORK ORDER',
        sanitizeText(record.workOrderNumber),
        'PART NO (P/N)',
        sanitizeText(record.partNumber),
      ],
      [
        'TECHNICIAN',
        sanitizeText(record.technicianName),
        'SERIAL NO (S/N)',
        sanitizeText(record.serialNumber),
      ],
    ],
  })

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 36) + 4

  // 4. Approved Technical Reference Strip (if present)
  if (record.referenceDocument || record.troubleshootingManual) {
    const refParts: string[] = []
    if (record.troubleshootingManual) refParts.push(`TSM: ${record.troubleshootingManual}`)
    if (record.referenceDocument && record.referenceDocument !== record.troubleshootingManual) {
      refParts.push(`REF: ${record.referenceDocument}`)
    }
    y = drawTechnicalTextBox(doc, {
      label: '// APPROVED TECHNICAL DATA REFERENCE (AMM / TSM)',
      text: refParts.join('   |   '),
      y,
      marginX,
      contentWidth,
      accentColor: COLORS.slateDark,
      fillColor: COLORS.lightBg,
      borderColor: COLORS.border,
      labelColor: COLORS.slateDark,
    })
  }

  // 5. Troubleshooting Action Performed
  y = drawTechnicalTextBox(doc, {
    label: '// ACTION PERFORMED',
    text: record.troubleshootingAction || 'No specific troubleshooting action logged.',
    y,
    marginX,
    contentWidth,
    accentColor: COLORS.slateMuted,
    fillColor: COLORS.white,
    borderColor: COLORS.border,
    labelColor: COLORS.slateText,
  })

  // 6. Root Cause Finding
  y = drawTechnicalTextBox(doc, {
    label: '// ROOT CAUSE FINDING',
    text: record.finding || 'No specific finding logged.',
    y,
    marginX,
    contentWidth,
    accentColor: COLORS.amber,
    fillColor: COLORS.amberTint,
    borderColor: COLORS.amberBorder,
    labelColor: COLORS.amber,
  })

  // 7. Rectification / Corrective Action
  y = drawTechnicalTextBox(doc, {
    label: '// RECTIFICATION / CORRECTIVE ACTION',
    text: record.rectification || 'No corrective action logged.',
    y,
    marginX,
    contentWidth,
    accentColor: COLORS.emerald,
    fillColor: COLORS.emeraldTint,
    borderColor: COLORS.emeraldBorder,
    labelColor: COLORS.emerald,
  })

  // 8. Technician Notes & Tags
  if (record.notes || (record.tags && record.tags.length > 0)) {
    const noteLines: string[] = []
    if (record.notes) noteLines.push(record.notes)
    if (record.tags && record.tags.length > 0) {
      noteLines.push(`TAGS: ${record.tags.join('  ')}`)
    }
    y = drawTechnicalTextBox(doc, {
      label: '// TECHNICIAN NOTES & TAGS',
      text: noteLines.join('\n'),
      y,
      marginX,
      contentWidth,
      accentColor: COLORS.slateMuted,
      fillColor: COLORS.lightBg,
      borderColor: COLORS.border,
      labelColor: COLORS.slateMuted,
    })
  }

  // 9. Evidence Photos Section
  const imageCount = opts.includeImages
    ? record.images.length
    : (opts.storedImageCount ?? record.images.length)

  if (opts.includeImages && record.images.length > 0) {
    if (y + 52 > bottomLimit) {
      doc.addPage()
      y = 17
    }

    // Section heading
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    doc.setTextColor(...COLORS.navy)
    doc.text(
      `// EVIDENCE & PHOTO DOCUMENTATION (${record.images.length} ATTACHED)`,
      marginX,
      y + 3
    )
    doc.setDrawColor(...COLORS.border)
    doc.setLineWidth(0.3)
    doc.line(marginX, y + 4.8, marginX + contentWidth, y + 4.8)
    y += 7.5

    const cols = record.images.length === 1 ? 1 : 2
    const gap = 4
    const cardW = cols === 1 ? Math.min(contentWidth, 130) : (contentWidth - gap) / 2
    const maxImgH = cols === 1 ? 74 : 52
    const captionBarH = 10

    for (let i = 0; i < record.images.length; i += cols) {
      checkAborted(opts.signal)
      const rowImgs = record.images.slice(i, i + cols)
      const rowHeight = maxImgH + captionBarH + 4

      if (y + rowHeight > bottomLimit) {
        doc.addPage()
        y = 17
      }

      for (let c = 0; c < rowImgs.length; c++) {
        checkAborted(opts.signal)
        const imgItem = rowImgs[c]
        opts.onImageProgress?.(i + c + 1, record.images.length)

        const cardX = marginX + c * (cardW + gap)
        // Outer photo frame
        doc.setFillColor(...COLORS.white)
        doc.setDrawColor(...COLORS.border)
        doc.setLineWidth(0.3)
        doc.rect(cardX, y, cardW, maxImgH + captionBarH, 'FD')

        const rasterized = await rasterizeImageForPdf(imgItem.url)

        if (rasterized) {
          const pad = 2
          const availW = cardW - pad * 2
          const availH = maxImgH - pad * 2
          const aspect = rasterized.width / rasterized.height
          let drawW = availW
          let drawH = drawW / aspect
          if (drawH > availH) {
            drawH = availH
            drawW = drawH * aspect
          }
          const imgX = cardX + (cardW - drawW) / 2
          const imgY = y + (maxImgH - drawH) / 2

          doc.addImage(rasterized.dataUrl, 'JPEG', imgX, imgY, drawW, drawH, undefined, 'MEDIUM')
        } else {
          doc.setFillColor(...COLORS.lightBg)
          doc.rect(cardX + 2, y + 2, cardW - 4, maxImgH - 4, 'F')
          doc.setFont('helvetica', 'italic')
          doc.setFontSize(7.5)
          doc.setTextColor(...COLORS.slateMuted)
          doc.text(
            '[Evidence image could not be embedded]',
            cardX + cardW / 2,
            y + maxImgH / 2,
            { align: 'center' }
          )
        }

        // Caption bar at bottom of photo card
        doc.setFillColor(...COLORS.lightBg)
        doc.setDrawColor(...COLORS.border)
        doc.rect(cardX, y + maxImgH, cardW, captionBarH, 'FD')

        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7.2)
        doc.setTextColor(...COLORS.navy)
        const captionLine = sanitizeText(
          `FIG ${i + c + 1}: ${imgItem.caption || 'Evidence Photo'}`
        )
        const truncatedCaption = (doc.splitTextToSize(captionLine, cardW - 5) as string[])[0] || captionLine
        doc.text(truncatedCaption, cardX + 2.5, y + maxImgH + 4.3)

        if (imgItem.fileName) {
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(6.5)
          doc.setTextColor(...COLORS.slateMuted)
          const fnText = (doc.splitTextToSize(sanitizeText(imgItem.fileName), cardW - 5) as string[])[0] || ''
          doc.text(fnText, cardX + 2.5, y + maxImgH + 8)
        }
      }

      y += rowHeight + 2
    }
  } else if (!opts.includeImages && imageCount > 0) {
    if (y + 10 > bottomLimit) {
      doc.addPage()
      y = 17
    }
    doc.setFillColor(...COLORS.lightBg)
    doc.setDrawColor(...COLORS.border)
    doc.setLineWidth(0.25)
    doc.rect(marginX, y, contentWidth, 8, 'FD')
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(7.5)
    doc.setTextColor(...COLORS.slateMuted)
    doc.text(
      `Evidence Photos: ${imageCount} photo(s) attached in database (omitted in text-only PDF backup).`,
      marginX + 3,
      y + 5.2
    )
    y += 11
  }

  // 10. Audit Metadata Strip
  if (y + 9 > bottomLimit) {
    doc.addPage()
    y = 17
  }
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.8)
  doc.setTextColor(...COLORS.slateMuted)
  doc.text(
    sanitizeText(
      `RECORD ID: ${record.id}   |   CREATED: ${formatDateTimeDisplay(record.createdAt)}   |   REVISED: ${formatDateTimeDisplay(record.updatedAt)}`
    ),
    marginX,
    y + 3
  )
}

/**
 * Generates a full multi-record PDF Backup (Detailed Technical Archive or Compact Summary Register).
 */
export async function generateTroubleshootingBackupPdf(
  options: PdfBackupOptions
): Promise<PdfBackupResult> {
  const { filters = {}, mode, includeImages, scopeLabel = 'Full Archive Backup', onProgress, signal } = options
  const wantImages = mode === 'detailed' && includeImages

  checkAborted(signal)
  onProgress?.({
    phase: 'fetching',
    current: 0,
    total: 1,
    message: 'Connecting to troubleshooting logbook database...',
  })

  // Step 1: Fetch all matching records in safe batches (Vercel 4.5MB limit safe)
  const allRecords: TroubleshootingRecordWithImages[] = []
  const allImageCounts: Record<string, number> = {}
  let offset = 0
  let total = 0

  while (true) {
    checkAborted(signal)
    const batch = await exportRecordsBatchFn({
      data: {
        ...filters,
        includeImages: wantImages,
        limit: wantImages ? 8 : 100,
        offset,
      },
    })

    total = batch.total
    allRecords.push(...batch.records)
    Object.assign(allImageCounts, batch.imageCounts)

    onProgress?.({
      phase: 'fetching',
      current: allRecords.length,
      total: Math.max(1, total),
      message: `Fetched ${allRecords.length} of ${total} troubleshooting record(s)...`,
    })

    if (batch.nextOffset === null || batch.records.length === 0) {
      break
    }
    offset = batch.nextOffset
  }

  if (allRecords.length === 0) {
    throw new Error('No troubleshooting records match the selected backup criteria.')
  }

  checkAborted(signal)
  onProgress?.({
    phase: 'rendering',
    current: 0,
    total: allRecords.length,
    message: 'Initializing PDF document engine...',
  })

  // Dynamic import so jsPDF stays strictly client-side and code-split
  const [{ jsPDF: JsPDF }, autoTableModule] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const autoTable = autoTableModule.default

  const generatedNow = new Date()
  const generatedAtDisplay = formatDateTimeDisplay(generatedNow.toISOString())
  const fileStamp = formatFileTimestamp(generatedNow)

  // Compute summary stats for cover/header
  const uniqueAircraftSet = new Set(allRecords.map((r) => r.aircraftRegistration))
  const pinnedCount = allRecords.filter((r) => r.isPinned).length
  const totalPhotosCount = allRecords.reduce(
    (sum, r) => sum + (wantImages ? r.images.length : allImageCounts[r.id] || 0),
    0
  )

  const sortedDates = allRecords
    .map((r) => r.date)
    .filter(Boolean)
    .sort()
  const dateSpanLabel =
    sortedDates.length > 0
      ? sortedDates[0] === sortedDates[sortedDates.length - 1]
        ? formatDateDisplay(sortedDates[0])
        : `${formatDateDisplay(sortedDates[0])}  to  ${formatDateDisplay(sortedDates[sortedDates.length - 1])}`
      : '—'

  if (mode === 'summary') {
    // ── COMPACT SUMMARY REGISTER (A4 LANDSCAPE) ───────────────────────────────
    const doc = new JsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
      compress: true,
    })

    const pageWidth = doc.internal.pageSize.getWidth()
    const marginX = 14
    const contentWidth = pageWidth - marginX * 2

    // Top Title Banner
    doc.setFillColor(...COLORS.navy)
    doc.rect(marginX, 12, contentWidth, 22, 'F')
    doc.setFillColor(...COLORS.amberBright)
    doc.rect(marginX, 34, contentWidth, 1.5, 'F')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(14)
    doc.setTextColor(...COLORS.white)
    doc.text('AEROLOG A320 — TROUBLESHOOTING LOGBOOK SUMMARY REGISTER', marginX + 5, 21)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(203, 213, 225)
    doc.text(
      sanitizeText(
        `SCOPE: ${scopeLabel}   |   RECORDS: ${allRecords.length}   |   AIRCRAFT: ${uniqueAircraftSet.size}   |   PERIOD: ${dateSpanLabel}`
      ),
      marginX + 5,
      28.5
    )

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(251, 191, 36)
    doc.text(`BACKUP: ${generatedAtDisplay}`, pageWidth - marginX - 5, 21, { align: 'right' })

    onProgress?.({
      phase: 'rendering',
      current: allRecords.length,
      total: allRecords.length,
      message: `Compiling ${allRecords.length} entries into summary register table...`,
    })

    const tableRows = allRecords.map((r, idx) => {
      const refParts = [r.troubleshootingManual, r.referenceDocument, r.partNumber ? `P/N ${r.partNumber}` : '']
        .filter(Boolean)
        .filter((v, i, arr) => arr.indexOf(v) === i)
      const defectBlock = r.faultMessage
        ? `[${r.faultMessage}]\n${r.defect}`
        : r.defect
      const rectBlock = `${r.rectification || '—'}\n[${r.result}]`

      return [
        String(idx + 1).padStart(2, '0'),
        r.date,
        `${r.aircraftRegistration}\n${r.aircraftType}`,
        `ATA ${r.ATAChapter}${r.ATASection ? `\n${r.ATASection}` : ''}`,
        sanitizeText(defectBlock),
        sanitizeText(r.finding || r.troubleshootingAction),
        sanitizeText(rectBlock),
        sanitizeText(refParts.join('\n')),
        sanitizeText(r.technicianName),
      ]
    })

    autoTable(doc, {
      startY: 39,
      margin: { top: 15, right: marginX, bottom: 15, left: marginX },
      head: [
        [
          '#',
          'DATE',
          'AIRCRAFT',
          'ATA',
          'ECAM / DEFECT SYMPTOM',
          'FINDING / INVESTIGATION',
          'RECTIFICATION & RESULT',
          'TSM / REF / P/N',
          'TECH',
        ],
      ],
      body: tableRows,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.2,
        cellPadding: 2,
        textColor: COLORS.navy,
        lineColor: COLORS.border,
        lineWidth: 0.2,
        valign: 'top',
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: COLORS.slateDark,
        textColor: COLORS.white,
        fontStyle: 'bold',
        fontSize: 7.2,
        halign: 'left',
      },
      alternateRowStyles: {
        fillColor: COLORS.lightBg,
      },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 20 },
        2: { cellWidth: 24, fontStyle: 'bold' },
        3: { cellWidth: 16, fontStyle: 'bold' },
        4: { cellWidth: 52 },
        5: { cellWidth: 48 },
        6: { cellWidth: 50 },
        7: { cellWidth: 28 },
        8: { cellWidth: 23 },
      },
    })

    applyRunningHeadersAndFooters(doc, {
      skipHeaderOnFirstPage: true,
      headerRightText: `SUMMARY REGISTER (${allRecords.length} RECORDS)`,
      generatedAt: generatedAtDisplay,
    })

    const fileName = `AEROLOG_A320_Summary_Backup_${fileStamp}.pdf`
    onProgress?.({
      phase: 'saving',
      current: allRecords.length,
      total: allRecords.length,
      message: `Saving ${fileName}...`,
    })
    doc.save(fileName)

    return {
      fileName,
      recordCount: allRecords.length,
      pageCount: doc.getNumberOfPages(),
    }
  }

  // ── FULL TECHNICAL ARCHIVE (A4 PORTRAIT) ────────────────────────────────────
  const doc = new JsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  })

  const pageWidth = doc.internal.pageSize.getWidth()
  const marginX = 14
  const contentWidth = pageWidth - marginX * 2

  // PAGE 1: COVER & ARCHIVE TELEMETRY SUMMARY
  doc.setFillColor(...COLORS.navy)
  doc.rect(0, 0, pageWidth, 56, 'F')
  doc.setFillColor(...COLORS.amberBright)
  doc.rect(0, 56, pageWidth, 2, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(251, 191, 36)
  doc.text('// AIRBUS A320 MAINTENANCE & DEFECT ARCHIVE', marginX, 18)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(22)
  doc.setTextColor(...COLORS.white)
  doc.text('AEROLOG A320', marginX, 30)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.setTextColor(226, 232, 240)
  doc.text('TROUBLESHOOTING LOGBOOK — OFFICIAL PDF BACKUP', marginX, 39)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(148, 163, 184)
  doc.text(
    sanitizeText(`BACKUP GENERATED: ${generatedAtDisplay}   |   SCOPE: ${scopeLabel}`),
    marginX,
    49
  )

  // KPI Summary Cards Row
  let y = 66
  const kpiGap = 4
  const kpiW = (contentWidth - kpiGap * 3) / 4
  const kpis = [
    { label: 'TOTAL LOGGED', value: String(allRecords.length).padStart(3, '0'), sub: 'DEFECT ENTRIES' },
    { label: 'FLEET TAILS', value: String(uniqueAircraftSet.size).padStart(2, '0'), sub: 'UNIQUE AIRFRAMES' },
    { label: 'PINNED REF', value: String(pinnedCount).padStart(2, '0'), sub: 'BOOKMARKED' },
    {
      label: 'EVIDENCE',
      value: String(totalPhotosCount).padStart(2, '0'),
      sub: wantImages ? 'PHOTOS EMBEDDED' : 'PHOTOS (OMITTED)',
    },
  ]

  kpis.forEach((kpi, idx) => {
    const x = marginX + idx * (kpiW + kpiGap)
    doc.setFillColor(...COLORS.lightBg)
    doc.setDrawColor(...COLORS.border)
    doc.setLineWidth(0.3)
    doc.rect(x, y, kpiW, 24, 'FD')
    doc.setFillColor(...(idx === 0 ? COLORS.amberBright : COLORS.navy))
    doc.rect(x, y, kpiW, 1.5, 'F')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(6.8)
    doc.setTextColor(...COLORS.slateMuted)
    doc.text(kpi.label, x + 3, y + 6.5)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(16)
    doc.setTextColor(...COLORS.navy)
    doc.text(kpi.value, x + 3, y + 15.5)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(6.5)
    doc.setTextColor(...COLORS.slateMuted)
    doc.text(kpi.sub, x + 3, y + 21)
  })

  y += 31

  // Backup Configuration Summary Table
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.5,
      textColor: COLORS.navy,
      lineColor: COLORS.border,
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: COLORS.slateDark,
      textColor: COLORS.white,
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    columnStyles: {
      0: { fontStyle: 'bold', textColor: COLORS.slateMuted, fillColor: COLORS.lightBg, cellWidth: 46 },
      1: { cellWidth: contentWidth - 46 },
    },
    head: [['ARCHIVE BACKUP METADATA', 'VALUE']],
    body: [
      ['BACKUP SCOPE', sanitizeText(scopeLabel)],
      ['DATE RANGE COVERED', sanitizeText(dateSpanLabel)],
      ['DOCUMENT FORMAT', 'Full Technical Archive (Cover + Master Index + Individual A4 Log Sheets)'],
      [
        'EVIDENCE PHOTOS',
        wantImages
          ? `Included (${totalPhotosCount} photo(s) embedded)`
          : `Excluded for compact file size (${totalPhotosCount} photo(s) remain in database)`,
      ],
      ['AIRCRAFT REGISTRATIONS', sanitizeText(Array.from(uniqueAircraftSet).sort().join(', '))],
    ],
  })

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 40) + 8

  // ATA Chapter Distribution Breakdown
  const ataCounts = new Map<string, number>()
  for (const r of allRecords) {
    ataCounts.set(r.ATAChapter, (ataCounts.get(r.ATAChapter) || 0) + 1)
  }
  const topAtas = Array.from(ataCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8.5)
  doc.setTextColor(...COLORS.navy)
  doc.text('// ATA CHAPTER DISTRIBUTION IN THIS BACKUP', marginX, y)
  y += 3

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 16 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: 2.2,
      textColor: COLORS.navy,
      lineColor: COLORS.border,
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: COLORS.slateDark,
      textColor: COLORS.white,
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: {
      fillColor: COLORS.lightBg,
    },
    columnStyles: {
      0: { cellWidth: 24, fontStyle: 'bold' },
      1: { cellWidth: contentWidth - 62 },
      2: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: 20, halign: 'right' },
    },
    head: [['ATA', 'SYSTEM TITLE', 'LOGS', 'SHARE']],
    body: topAtas.map(([ch, count]) => [
      `ATA ${ch}`,
      sanitizeText(getAtaTitle(ch)),
      String(count),
      `${Math.round((count / allRecords.length) * 100)}%`,
    ]),
  })

  // PAGE 2+: MASTER LOGBOOK INDEX
  doc.addPage()
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(...COLORS.navy)
  doc.text('MASTER TROUBLESHOOTING INDEX', marginX, 20)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...COLORS.slateMuted)
  doc.text(
    `Chronological register of ${allRecords.length} archived defect & troubleshooting log entries (newest first).`,
    marginX,
    25
  )

  autoTable(doc, {
    startY: 29,
    margin: { top: 16, right: marginX, bottom: 16, left: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.3,
      cellPadding: 2,
      textColor: COLORS.navy,
      lineColor: COLORS.border,
      lineWidth: 0.2,
      valign: 'top',
    },
    headStyles: {
      fillColor: COLORS.navy,
      textColor: COLORS.white,
      fontStyle: 'bold',
      fontSize: 7.3,
    },
    alternateRowStyles: {
      fillColor: COLORS.lightBg,
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 20 },
      2: { cellWidth: 19, fontStyle: 'bold' },
      3: { cellWidth: 15, fontStyle: 'bold' },
      4: { cellWidth: 74 },
      5: { cellWidth: 45 },
    },
    head: [['#', 'DATE', 'A/C REG', 'ATA', 'DEFECT / ECAM MESSAGE', 'RESULT & REF']],
    body: allRecords.map((r, idx) => {
      const defectPreview = r.faultMessage
        ? `[${r.faultMessage}] ${r.defect}`
        : r.defect
      const shortDefect = defectPreview.length > 150 ? `${defectPreview.slice(0, 147)}...` : defectPreview
      const resultWithRef = r.troubleshootingManual
        ? `${r.result}\n${r.troubleshootingManual}`
        : r.result

      return [
        String(idx + 1).padStart(2, '0'),
        r.date,
        r.aircraftRegistration,
        `ATA ${r.ATAChapter}`,
        sanitizeText(shortDefect),
        sanitizeText(resultWithRef),
      ]
    }),
  })

  // INDIVIDUAL DETAILED TECHNICAL LOG SHEETS
  for (let i = 0; i < allRecords.length; i++) {
    checkAborted(signal)
    const record = allRecords[i]
    doc.addPage()

    onProgress?.({
      phase: 'rendering',
      current: i + 1,
      total: allRecords.length,
      message: `Rendering log ${i + 1}/${allRecords.length}: ${record.aircraftRegistration} (ATA ${record.ATAChapter})...`,
    })

    await renderDetailedRecordSheet(doc, autoTable, record, {
      entryIndex: i + 1,
      totalEntries: allRecords.length,
      includeImages: wantImages,
      storedImageCount: allImageCounts[record.id] ?? record.images.length,
      signal,
      onImageProgress: (imgIdx, imgTotal) => {
        onProgress?.({
          phase: 'images',
          current: i + 1,
          total: allRecords.length,
          message: `Embedding photo ${imgIdx}/${imgTotal} for ${record.aircraftRegistration} (${i + 1}/${allRecords.length})...`,
        })
      },
    })
  }

  applyRunningHeadersAndFooters(doc, {
    skipHeaderOnFirstPage: true,
    headerRightText: `FULL ARCHIVE (${allRecords.length} LOGS)`,
    generatedAt: generatedAtDisplay,
  })

  const fileName = `AEROLOG_A320_TechLog_Backup_${fileStamp}.pdf`
  onProgress?.({
    phase: 'saving',
    current: allRecords.length,
    total: allRecords.length,
    message: `Finalizing and downloading ${fileName}...`,
  })
  doc.save(fileName)

  return {
    fileName,
    recordCount: allRecords.length,
    pageCount: doc.getNumberOfPages(),
  }
}

/**
 * Generates a single-record A4 Portrait Technical Maintenance Sheet PDF.
 */
export async function generateSingleRecordPdf(
  record: TroubleshootingRecordWithImages,
  opts?: {
    includeImages?: boolean
    onProgress?: (progress: PdfBackupProgress) => void
  }
): Promise<PdfBackupResult> {
  const includeImages = opts?.includeImages ?? true

  opts?.onProgress?.({
    phase: 'rendering',
    current: 1,
    total: 1,
    message: `Preparing PDF sheet for ${record.aircraftRegistration}...`,
  })

  const [{ jsPDF: JsPDF }, autoTableModule] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const autoTable = autoTableModule.default

  const doc = new JsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  })

  const generatedNow = new Date()
  const generatedAtDisplay = formatDateTimeDisplay(generatedNow.toISOString())

  await renderDetailedRecordSheet(doc, autoTable, record, {
    includeImages,
    storedImageCount: record.images.length,
    onImageProgress: (imgIdx, imgTotal) => {
      opts?.onProgress?.({
        phase: 'images',
        current: imgIdx,
        total: imgTotal,
        message: `Embedding evidence photo ${imgIdx}/${imgTotal}...`,
      })
    },
  })

  applyRunningHeadersAndFooters(doc, {
    skipHeaderOnFirstPage: false,
    headerRightText: `${record.aircraftRegistration} // ATA ${record.ATAChapter} // ${record.date}`,
    generatedAt: generatedAtDisplay,
  })

  const safeReg = record.aircraftRegistration.replace(/[^A-Za-z0-9-]/g, '')
  const safeDate = record.date.replace(/[^0-9-]/g, '')
  const fileName = `AEROLOG_${safeReg}_ATA${record.ATAChapter}_${safeDate}.pdf`

  opts?.onProgress?.({
    phase: 'saving',
    current: 1,
    total: 1,
    message: `Downloading ${fileName}...`,
  })
  doc.save(fileName)

  return {
    fileName,
    recordCount: 1,
    pageCount: doc.getNumberOfPages(),
  }
}
