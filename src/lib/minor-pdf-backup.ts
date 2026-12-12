import { exportMinorLogsBatchFn } from '../server/minor-log'
import { formatDuration } from './media-utils'
import type { MinorLogSearchParams, MinorLogWithMedia } from '../types/minor-log'
import type jsPDF from 'jspdf'

const COLORS = {
  navy: [15, 23, 42] as [number, number, number],
  slateDark: [30, 41, 59] as [number, number, number],
  slateMuted: [100, 116, 139] as [number, number, number],
  border: [203, 213, 225] as [number, number, number],
  lightBg: [248, 250, 252] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  sky: [2, 132, 199] as [number, number, number],
  amber: [217, 119, 6] as [number, number, number],
  rose: [225, 29, 72] as [number, number, number],
  emerald: [5, 150, 105] as [number, number, number],
}

function sanitizeText(val: string | null | undefined, fallback = '—'): string {
  if (!val || !val.trim()) return fallback
  return (
    val
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/…/g, '...')
      .replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF\u2013\u2014\u2022]/g, '')
      .trim() || fallback
  )
}

function formatStamp(d = new Date()): string {
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${yyyy}${mm}${dd}_${hh}${min}`
}

async function rasterizeImage(url: string): Promise<{ dataUrl: string; w: number; h: number } | null> {
  if (typeof window === 'undefined' || !url) return null
  return new Promise((resolve) => {
    const img = new Image()
    let done = false
    const finish = (v: { dataUrl: string; w: number; h: number } | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(v)
    }
    const timer = setTimeout(() => finish(null), 6000)
    if (url.startsWith('http')) img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const nw = img.naturalWidth || 640
        const nh = img.naturalHeight || 400
        const scale = Math.min(1, 900 / Math.max(nw, nh))
        const w = Math.max(1, Math.round(nw * scale))
        const h = Math.max(1, Math.round(nh * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) return finish(null)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        finish({ dataUrl: canvas.toDataURL('image/jpeg', 0.8), w, h })
      } catch {
        finish(null)
      }
    }
    img.onerror = () => finish(null)
    img.src = url
  })
}

function applyFooters(doc: jsPDF, generatedAt: string) {
  const totalPages = doc.getNumberOfPages()
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p)
    doc.setDrawColor(...COLORS.border)
    doc.setLineWidth(0.3)
    doc.line(14, ph - 11.5, pw - 14, ph - 11.5)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...COLORS.slateMuted)
    doc.text(`AEROLOG A320 MINOR / AFML LOG BACKUP  |  GENERATED: ${generatedAt}`, 14, ph - 8)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(...COLORS.navy)
    doc.text(`PAGE ${p} OF ${totalPages}`, pw - 14, ph - 8, { align: 'right' })
  }
}

/**
 * Generates an A4 Portrait PDF backup for Minor / AFML Logs (including photos & video poster frames).
 */
export async function generateMinorLogsBackupPdf(opts?: {
  filters?: MinorLogSearchParams
  includeMedia?: boolean
  scopeLabel?: string
}): Promise<{ fileName: string; recordCount: number; pageCount: number }> {
  const includeMedia = opts?.includeMedia ?? true
  const filters = opts?.filters || {}

  // Fetch in safe batches
  const allLogs: MinorLogWithMedia[] = []
  let offset = 0
  while (true) {
    const batch = await exportMinorLogsBatchFn({
      data: { ...filters, includeMedia, limit: includeMedia ? 10 : 100, offset },
    })
    allLogs.push(...batch.logs)
    if (batch.nextOffset === null || batch.logs.length === 0) break
    offset = batch.nextOffset
  }

  if (allLogs.length === 0) {
    throw new Error('Tidak ada data Minor Log yang sesuai filter untuk di-backup.')
  }

  const [{ jsPDF: JsPDF }, autoTableModule] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const autoTable = autoTableModule.default

  const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  const marginX = 14
  const contentW = pw - marginX * 2
  const generatedAt = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

  const openCnt = allLogs.filter((l) => l.status === 'OPEN').length
  const reopenCnt = allLogs.filter((l) => l.status === 'REOPEN').length
  const closedCnt = allLogs.filter((l) => l.status === 'CLOSED').length

  // Header Banner
  doc.setFillColor(...COLORS.navy)
  doc.rect(marginX, 12, contentW, 24, 'F')
  doc.setFillColor(...COLORS.sky)
  doc.rect(marginX, 36, contentW, 1.5, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.setTextColor(...COLORS.white)
  doc.text('AEROLOG A320 — MINOR / AFML LOGBOOK PDF BACKUP', marginX + 5, 22)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(203, 213, 225)
  doc.text(
    sanitizeText(
      `SCOPE: ${opts?.scopeLabel || 'All Minor Logs'}  |  TOTAL: ${allLogs.length}  |  OPEN: ${openCnt}  |  REOPEN: ${reopenCnt}  |  CLOSED: ${closedCnt}`
    ),
    marginX + 5,
    30
  )

  // Summary Register Table
  autoTable(doc, {
    startY: 42,
    margin: { left: marginX, right: marginX, bottom: 16 },
    theme: 'grid',
    head: [['#', 'DATE', 'REG', 'NO. AFML', 'STATUS', 'TROUBLE SINGKAT', 'MEDIA']],
    body: allLogs.map((l, i) => {
      const imgs = l.media.filter((m) => m.mediaType === 'image').length
      const vids = l.media.filter((m) => m.mediaType === 'video').length
      const mediaTxt = [imgs ? `${imgs} foto` : '', vids ? `${vids} video` : '']
        .filter(Boolean)
        .join(', ') || '-'
      return [
        String(i + 1).padStart(2, '0'),
        l.date,
        l.aircraftRegistration,
        sanitizeText(l.afmlNumber),
        l.status,
        sanitizeText(l.trouble),
        mediaTxt,
      ]
    }),
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: 2.2,
      textColor: COLORS.navy,
      lineColor: COLORS.border,
      lineWidth: 0.2,
      valign: 'top',
    },
    headStyles: {
      fillColor: COLORS.slateDark,
      textColor: COLORS.white,
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: { fillColor: COLORS.lightBg },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 20 },
      2: { cellWidth: 18, fontStyle: 'bold' },
      3: { cellWidth: 26, fontStyle: 'bold' },
      4: { cellWidth: 16, fontStyle: 'bold', halign: 'center' },
      5: { cellWidth: 74 },
      6: { cellWidth: 20 },
    },
  })

  // Optional Media Appendix (photos + video poster thumbnails)
  if (includeMedia) {
    const logsWithMedia = allLogs.filter((l) => l.media.length > 0)
    if (logsWithMedia.length > 0) {
      doc.addPage()
      let y = 16
      const bottomLimit = ph - 16

      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11)
      doc.setTextColor(...COLORS.navy)
      doc.text('LAMPIRAN FOTO & THUMBNAIL VIDEO', marginX, y)
      y += 6

      for (const log of logsWithMedia) {
        if (y + 56 > bottomLimit) {
          doc.addPage()
          y = 16
        }

        // Entry mini-banner
        doc.setFillColor(...COLORS.lightBg)
        doc.setDrawColor(...COLORS.border)
        doc.rect(marginX, y, contentW, 8, 'FD')
        const statusColor =
          log.status === 'REOPEN'
            ? COLORS.rose
            : log.status === 'CLOSED'
              ? COLORS.emerald
              : COLORS.amber
        doc.setFillColor(...statusColor)
        doc.rect(marginX, y, 2, 8, 'F')

        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8)
        doc.setTextColor(...COLORS.navy)
        doc.text(
          sanitizeText(
            `${log.aircraftRegistration}  |  AFML ${log.afmlNumber}  |  [${log.status}]  |  ${log.date}`
          ),
          marginX + 4.5,
          y + 5.2
        )
        y += 10

        const cols = 2
        const gap = 4
        const cardW = (contentW - gap) / 2
        const imgH = 44
        const capH = 8

        for (let i = 0; i < log.media.length; i += cols) {
          const rowItems = log.media.slice(i, i + cols)
          if (y + imgH + capH + 4 > bottomLimit) {
            doc.addPage()
            y = 16
          }

          for (let c = 0; c < rowItems.length; c++) {
            const item = rowItems[c]
            const cx = marginX + c * (cardW + gap)
            doc.setFillColor(...COLORS.white)
            doc.setDrawColor(...COLORS.border)
            doc.rect(cx, y, cardW, imgH + capH, 'FD')

            const srcUrl = item.mediaType === 'video' ? item.thumbnailUrl : item.url
            const raster = srcUrl ? await rasterizeImage(srcUrl) : null

            if (raster) {
              const pad = 1.5
              const aw = cardW - pad * 2
              const ah = imgH - pad * 2
              const aspect = raster.w / raster.h
              let dw = aw
              let dh = dw / aspect
              if (dh > ah) {
                dh = ah
                dw = dh * aspect
              }
              doc.addImage(
                raster.dataUrl,
                'JPEG',
                cx + (cardW - dw) / 2,
                y + (imgH - dh) / 2,
                dw,
                dh,
                undefined,
                'MEDIUM'
              )
            } else {
              doc.setFillColor(...COLORS.lightBg)
              doc.rect(cx + 1.5, y + 1.5, cardW - 3, imgH - 3, 'F')
              doc.setFont('helvetica', 'bold')
              doc.setFontSize(7.5)
              doc.setTextColor(...COLORS.slateMuted)
              doc.text(
                item.mediaType === 'video'
                  ? `[VIDEO CLIP: ${sanitizeText(item.fileName)}]`
                  : '[Image unavailable]',
                cx + cardW / 2,
                y + imgH / 2,
                { align: 'center' }
              )
            }

            doc.setFillColor(...COLORS.lightBg)
            doc.rect(cx, y + imgH, cardW, capH, 'FD')
            doc.setFont('helvetica', 'bold')
            doc.setFontSize(7)
            doc.setTextColor(...(item.mediaType === 'video' ? COLORS.sky : COLORS.navy))
            const prefix =
              item.mediaType === 'video'
                ? `[VIDEO ${formatDuration(item.duration)}] `
                : '[FOTO] '
            const cap = sanitizeText(prefix + (item.caption || item.fileName || 'Attachment'))
            const line = (doc.splitTextToSize(cap, cardW - 4) as string[])[0] || cap
            doc.text(line, cx + 2, y + imgH + 5)
          }

          y += imgH + capH + 4
        }

        y += 2
      }
    }
  }

  applyFooters(doc, generatedAt)
  const fileName = `AEROLOG_A320_MinorAFML_Backup_${formatStamp()}.pdf`
  doc.save(fileName)

  return {
    fileName,
    recordCount: allLogs.length,
    pageCount: doc.getNumberOfPages(),
  }
}
