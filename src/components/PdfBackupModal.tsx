import { useState, useEffect, useRef } from 'react'
import {
  FileDown,
  X,
  FileText,
  Table2,
  Image as ImageIcon,
  Calendar,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Star,
  Filter,
  Archive,
} from 'lucide-react'
import type { SearchFilterParams } from '../types/techlog'
import {
  generateTroubleshootingBackupPdf,
  type PdfBackupMode,
  type PdfBackupProgress,
} from '../lib/pdf-backup'
import { useToast } from './Toast'

type BackupScope = 'all' | 'filtered' | 'pinned'

interface PdfBackupModalProps {
  isOpen: boolean
  onClose: () => void
  activeFilters?: SearchFilterParams
  filteredTotal?: number
  totalRecordsHint?: number
}

function hasAnyActiveFilter(filters?: SearchFilterParams): boolean {
  if (!filters) return false
  return Boolean(
    (filters.query && filters.query.trim()) ||
      (filters.aircraftRegistration && filters.aircraftRegistration !== 'ALL') ||
      (filters.ATAChapter && filters.ATAChapter !== 'ALL') ||
      (filters.result && filters.result !== 'ALL') ||
      (filters.tag && filters.tag !== 'ALL') ||
      filters.startDate ||
      filters.endDate ||
      filters.monthYear ||
      filters.pinnedOnly
  )
}

function describeActiveFilters(filters?: SearchFilterParams): string {
  if (!filters) return 'All Records'
  const parts: string[] = []
  if (filters.query?.trim()) parts.push(`Query "${filters.query.trim()}"`)
  if (filters.aircraftRegistration && filters.aircraftRegistration !== 'ALL') {
    parts.push(`A/C ${filters.aircraftRegistration}`)
  }
  if (filters.ATAChapter && filters.ATAChapter !== 'ALL') {
    parts.push(`ATA ${filters.ATAChapter}`)
  }
  if (filters.result && filters.result !== 'ALL') parts.push(`Status: ${filters.result}`)
  if (filters.tag && filters.tag !== 'ALL') parts.push(`Tag: ${filters.tag}`)
  if (filters.startDate || filters.endDate) {
    parts.push(`Dates ${filters.startDate || '...'} to ${filters.endDate || '...'}`)
  }
  if (filters.pinnedOnly) parts.push('Pinned Only')
  return parts.length > 0 ? parts.join(' • ') : 'All Records'
}

export default function PdfBackupModal({
  isOpen,
  onClose,
  activeFilters,
  filteredTotal,
  totalRecordsHint,
}: PdfBackupModalProps) {
  const { success, error, info } = useToast()
  const hasFilters = hasAnyActiveFilter(activeFilters)

  const [scope, setScope] = useState<BackupScope>(hasFilters ? 'filtered' : 'all')
  const [mode, setMode] = useState<PdfBackupMode>('detailed')
  const [includeImages, setIncludeImages] = useState<boolean>(true)
  const [startDate, setStartDate] = useState<string>('')
  const [endDate, setEndDate] = useState<string>('')

  const [isGenerating, setIsGenerating] = useState(false)
  const [progress, setProgress] = useState<PdfBackupProgress | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)

  // Reset scope default when modal opens
  useEffect(() => {
    if (isOpen) {
      setScope(hasFilters ? 'filtered' : 'all')
      setErrorMessage(null)
      setProgress(null)
    }
  }, [isOpen, hasFilters])

  // Escape key closes modal when not generating
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isGenerating) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isGenerating, onClose])

  if (!isOpen) return null

  const handleCancelGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
  }

  const handleGenerate = async () => {
    setIsGenerating(true)
    setErrorMessage(null)
    setProgress({
      phase: 'fetching',
      current: 0,
      total: 1,
      message: 'Starting PDF backup...',
    })

    const controller = new AbortController()
    abortControllerRef.current = controller

    try {
      let queryFilters: SearchFilterParams = {}
      let scopeLabel = 'Full Archive Backup'

      if (scope === 'filtered' && activeFilters) {
        queryFilters = {
          query: activeFilters.query || '',
          aircraftRegistration: activeFilters.aircraftRegistration || 'ALL',
          ATAChapter: activeFilters.ATAChapter || 'ALL',
          startDate: activeFilters.startDate || '',
          endDate: activeFilters.endDate || '',
          monthYear: activeFilters.monthYear || '',
          result: activeFilters.result || 'ALL',
          tag: activeFilters.tag || 'ALL',
          pinnedOnly: Boolean(activeFilters.pinnedOnly),
        }
        scopeLabel = `Filtered View (${describeActiveFilters(activeFilters)})`
      } else if (scope === 'pinned') {
        queryFilters = {
          pinnedOnly: true,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }
        scopeLabel =
          startDate || endDate
            ? `Pinned Records (${startDate || '...'} to ${endDate || '...'})`
            : 'Pinned Favorites Only'
      } else {
        queryFilters = {
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }
        scopeLabel =
          startDate || endDate
            ? `Archive Date Range (${startDate || '...'} to ${endDate || '...'})`
            : 'Full Archive (All Logs)'
      }

      const result = await generateTroubleshootingBackupPdf({
        filters: queryFilters,
        mode,
        includeImages: mode === 'detailed' ? includeImages : false,
        scopeLabel,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      })

      success(
        `PDF backup ready: ${result.fileName} (${result.recordCount} log${result.recordCount > 1 ? 's' : ''}, ${result.pageCount} page${result.pageCount > 1 ? 's' : ''})`
      )
      onClose()
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        info('PDF backup generation cancelled.')
      } else {
        const msg = err instanceof Error ? err.message : 'Failed to generate PDF backup.'
        setErrorMessage(msg)
        error(msg)
      }
    } finally {
      setIsGenerating(false)
      abortControllerRef.current = null
    }
  }

  const progressPercent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-backup-title"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#111622] border border-slate-300 dark:border-[#1e2638] rounded-sm shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 relative">
        {/* Top Amber Accent Strip */}
        <div className="h-1 w-full bg-amber-500" />

        {/* Header */}
        <div className="flex items-start justify-between p-5 pb-4 border-b border-slate-200 dark:border-[#1e2638]">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-sm bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
              <FileDown className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] font-mono tracking-widest text-amber-600 dark:text-amber-400 uppercase font-bold">
                // ARCHIVE BACKUP UTILITY
              </div>
              <h2
                id="pdf-backup-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-white uppercase tracking-tight"
              >
                Export Troubleshooting Log PDF
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isGenerating}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-sm disabled:opacity-40 transition"
            aria-label="Close backup dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* 1. Backup Scope */}
          <div className="space-y-2">
            <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              1. BACKUP SCOPE
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setScope('all')}
                className={`p-3 rounded-sm border text-left transition flex items-start gap-2.5 ${
                  scope === 'all'
                    ? 'border-amber-500 bg-amber-500/10 text-slate-900 dark:text-white'
                    : 'border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-600 dark:text-slate-400 hover:border-slate-400'
                }`}
              >
                <Archive className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-mono text-xs font-bold uppercase">
                    Full Archive
                    {typeof totalRecordsHint === 'number' ? ` (${totalRecordsHint})` : ''}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Backup all troubleshooting logs in the database
                  </p>
                </div>
              </button>

              {hasFilters && (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setScope('filtered')}
                  className={`p-3 rounded-sm border text-left transition flex items-start gap-2.5 ${
                    scope === 'filtered'
                      ? 'border-amber-500 bg-amber-500/10 text-slate-900 dark:text-white'
                      : 'border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-600 dark:text-slate-400 hover:border-slate-400'
                  }`}
                >
                  <Filter className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-bold uppercase">
                      Current Filter
                      {typeof filteredTotal === 'number' ? ` (${filteredTotal})` : ''}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      {describeActiveFilters(activeFilters)}
                    </p>
                  </div>
                </button>
              )}

              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setScope('pinned')}
                className={`p-3 rounded-sm border text-left transition flex items-start gap-2.5 ${
                  scope === 'pinned'
                    ? 'border-amber-500 bg-amber-500/10 text-slate-900 dark:text-white'
                    : 'border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-600 dark:text-slate-400 hover:border-slate-400'
                }`}
              >
                <Star className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-mono text-xs font-bold uppercase">Pinned Only</div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Export only bookmarked reference defects
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Optional Date Range Filter (for Full Archive / Pinned) */}
          {scope !== 'filtered' && (
            <div className="space-y-2">
              <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-500" />
                <span>OPTIONAL DATE RANGE (LEAVE BLANK FOR ALL DATES)</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="block text-[10px] font-mono text-slate-400 uppercase mb-1">
                    FROM DATE
                  </span>
                  <input
                    type="date"
                    value={startDate}
                    disabled={isGenerating}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full text-xs font-mono py-1.5 px-2.5 rounded-sm border border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <span className="block text-[10px] font-mono text-slate-400 uppercase mb-1">
                    TO DATE
                  </span>
                  <input
                    type="date"
                    value={endDate}
                    disabled={isGenerating}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full text-xs font-mono py-1.5 px-2.5 rounded-sm border border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* 2. PDF Layout Format */}
          <div className="space-y-2">
            <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              2. DOCUMENT LAYOUT FORMAT
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setMode('detailed')}
                className={`p-3 rounded-sm border text-left transition flex items-start gap-2.5 ${
                  mode === 'detailed'
                    ? 'border-amber-500 bg-amber-500/10 text-slate-900 dark:text-white'
                    : 'border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-600 dark:text-slate-400 hover:border-slate-400'
                }`}
              >
                <FileText className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-mono text-xs font-bold uppercase">
                    Full Technical Archive
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    A4 Portrait • Cover stats + Master Index + Complete individual log sheets
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={isGenerating}
                onClick={() => setMode('summary')}
                className={`p-3 rounded-sm border text-left transition flex items-start gap-2.5 ${
                  mode === 'summary'
                    ? 'border-amber-500 bg-amber-500/10 text-slate-900 dark:text-white'
                    : 'border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-600 dark:text-slate-400 hover:border-slate-400'
                }`}
              >
                <Table2 className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-mono text-xs font-bold uppercase">
                    Compact Register
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    A4 Landscape • Dense summary table for quick handover & printing
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* 3. Evidence Photos Toggle (Detailed mode only) */}
          {mode === 'detailed' && (
            <label className="flex items-start gap-3 p-3 rounded-sm border border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] cursor-pointer hover:border-amber-500/60 transition">
              <input
                type="checkbox"
                checked={includeImages}
                disabled={isGenerating}
                onChange={(e) => setIncludeImages(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-amber-500 rounded-xs"
              />
              <div className="flex-1">
                <div className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-slate-800 dark:text-slate-200">
                  <ImageIcon className="w-3.5 h-3.5 text-amber-500" />
                  <span>Embed Evidence Photos in PDF</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Includes attached defect &amp; BITE test photos with captions. Uncheck for a faster, smaller text-only backup file.
                </p>
              </div>
            </label>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div className="flex items-start gap-2.5 p-3 rounded-sm border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs font-mono text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Live Progress Bar */}
          {isGenerating && progress && (
            <div className="p-3.5 rounded-sm border border-amber-500/40 bg-amber-500/5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="flex items-center gap-1.5 font-bold text-amber-600 dark:text-amber-400 uppercase">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>[{progress.phase}]</span>
                </span>
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {progressPercent}%
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-200 dark:bg-[#1e2638] rounded-xs overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-200"
                  style={{ width: `${Math.max(8, progressPercent)}%` }}
                />
              </div>
              <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                {progress.message}
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-[#1e2638] bg-slate-50 dark:bg-[#0c1018]">
          <div className="hidden sm:flex items-center gap-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            <span>A4 PRINT-READY • OFFLINE PDF ARCHIVE</span>
          </div>

          <div className="flex items-center gap-2.5 ml-auto">
            {isGenerating ? (
              <button
                type="button"
                onClick={handleCancelGeneration}
                className="px-3.5 py-1.5 text-xs font-mono font-semibold uppercase rounded-sm border border-rose-300 dark:border-rose-800 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition"
              >
                ABORT
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs font-mono font-medium uppercase rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] hover:bg-slate-100 dark:hover:bg-[#161d2a] text-slate-700 dark:text-slate-300 transition"
              >
                CANCEL
              </button>
            )}

            <button
              type="button"
              disabled={isGenerating}
              onClick={() => void handleGenerate()}
              className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-mono font-bold uppercase tracking-wider rounded-sm bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 shadow-xs disabled:opacity-60 disabled:cursor-not-allowed transition"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>GENERATING PDF...</span>
                </>
              ) : (
                <>
                  <FileDown className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>DOWNLOAD PDF BACKUP</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
