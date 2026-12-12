import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState, useEffect } from 'react'
import {
  ClipboardList,
  Plus,
  Search,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Loader2,
  X,
  RotateCcw,
} from 'lucide-react'
import {
  MINOR_LOG_STATUSES,
  type MinorLogSearchParams,
  type MinorLogStatus,
} from '../../types/minor-log'
import { useSearchMinorLogs, useMinorLogFilterOptions } from '../../lib/minor-api-client'
import { generateMinorLogsBackupPdf } from '../../lib/minor-pdf-backup'
import MinorLogCard from '../../components/MinorLogCard'
import LoadingState from '../../components/LoadingState'
import { useToast } from '../../components/Toast'

export const Route = createFileRoute('/minor/')({
  validateSearch: (search: Record<string, unknown>): MinorLogSearchParams => {
    const rawStatus = String(search.status || 'ALL')
    const validStatus: 'ALL' | MinorLogStatus = (
      ['ALL', ...MINOR_LOG_STATUSES] as string[]
    ).includes(rawStatus)
      ? (rawStatus as 'ALL' | MinorLogStatus)
      : 'ALL'

    return {
      query: (search.query as string) || '',
      aircraftRegistration: (search.aircraftRegistration as string) || 'ALL',
      status: validStatus,
      startDate: (search.startDate as string) || '',
      endDate: (search.endDate as string) || '',
      limit: Number(search.limit) || 18,
      offset: Number(search.offset) || 0,
    }
  },
  component: MinorLogsListPage,
})

function MinorLogsListPage() {
  const navigate = useNavigate()
  const searchParams = Route.useSearch()
  const { success, error } = useToast()

  const [localSearch, setLocalSearch] = useState(searchParams.query || '')
  const [isExportingPdf, setIsExportingPdf] = useState(false)

  useEffect(() => {
    setLocalSearch(searchParams.query || '')
  }, [searchParams.query])

  const { data, isLoading, isError, refetch } = useSearchMinorLogs(searchParams)
  const { data: filterOptions } = useMinorLogFilterOptions()

  const logs = data?.logs || []
  const total = data?.total || 0
  const statusCounts = data?.statusCounts || { all: 0, open: 0, reopen: 0, closed: 0 }

  const limit = searchParams.limit || 18
  const offset = searchParams.offset || 0
  const currentPage = Math.floor(offset / limit) + 1
  const totalPages = Math.ceil(total / limit) || 1

  const updateSearch = (patch: Partial<MinorLogSearchParams>) => {
    navigate({
      to: '/minor',
      search: {
        ...searchParams,
        ...patch,
      },
    })
  }

  const handleReset = () => {
    setLocalSearch('')
    navigate({
      to: '/minor',
      search: {
        query: '',
        aircraftRegistration: 'ALL',
        status: 'ALL',
        startDate: '',
        endDate: '',
        limit: 18,
        offset: 0,
      },
    })
  }

  const handleBackupPdf = async () => {
    setIsExportingPdf(true)
    try {
      const scopeParts: string[] = []
      if (searchParams.status && searchParams.status !== 'ALL') {
        scopeParts.push(`Status: ${searchParams.status}`)
      }
      if (searchParams.aircraftRegistration && searchParams.aircraftRegistration !== 'ALL') {
        scopeParts.push(`A/C: ${searchParams.aircraftRegistration}`)
      }
      if (searchParams.query) scopeParts.push(`Query: "${searchParams.query}"`)

      const res = await generateMinorLogsBackupPdf({
        filters: searchParams,
        includeMedia: true,
        scopeLabel: scopeParts.length > 0 ? scopeParts.join(' • ') : 'All Minor / AFML Logs',
      })
      success(`PDF backup selesai: ${res.fileName} (${res.recordCount} log, ${res.pageCount} hal)`)
    } catch (err) {
      error(err instanceof Error ? err.message : 'Gagal membuat backup PDF.')
    } finally {
      setIsExportingPdf(false)
    }
  }

  const hasActiveFilters = Boolean(
    searchParams.query ||
      (searchParams.aircraftRegistration && searchParams.aircraftRegistration !== 'ALL') ||
      (searchParams.status && searchParams.status !== 'ALL') ||
      searchParams.startDate ||
      searchParams.endDate
  )

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-300 dark:border-[#1e2638] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-bold text-sky-600 dark:text-sky-400 uppercase tracking-widest">
              // QUICK AFML LOGBOOK
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white uppercase font-sans flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-sky-500" />
            <span>Minor / AFML Log</span>
          </h1>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
            TROUBLE SINGKAT • REGISTRASI • NOMOR AFML • OPEN / REOPEN • FOTO &amp; VIDEO
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={isExportingPdf || statusCounts.all === 0}
            onClick={() => void handleBackupPdf()}
            title="Backup Minor / AFML Logs ke PDF"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 disabled:opacity-50 transition"
          >
            {isExportingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
            ) : (
              <FileDown className="w-3.5 h-3.5 text-sky-500" />
            )}
            <span>{isExportingPdf ? 'EXPORTING...' : '[BACKUP PDF]'}</span>
          </button>

          <Link
            to="/minor/new"
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-slate-950 font-mono text-xs font-bold uppercase tracking-wider shadow-xs transition"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>+ MINOR LOG</span>
          </Link>
        </div>
      </div>

      {/* Status Filter Tabs (ALL / OPEN / REOPEN / CLOSED) */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { key: 'ALL' as const, label: 'ALL', count: statusCounts.all, active: 'bg-slate-900 text-sky-400 dark:bg-[#142033] dark:text-sky-400 border-sky-500/50' },
          { key: 'OPEN' as const, label: 'OPEN', count: statusCounts.open, active: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500' },
          { key: 'REOPEN' as const, label: 'REOPEN', count: statusCounts.reopen, active: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500' },
          { key: 'CLOSED' as const, label: 'CLOSED', count: statusCounts.closed, active: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500' },
        ].map((tab) => {
          const isSelected = (searchParams.status || 'ALL') === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => updateSearch({ status: tab.key, offset: 0 })}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm border text-xs font-mono font-bold uppercase tracking-wider transition ${
                isSelected
                  ? tab.active
                  : 'border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-600 dark:text-slate-400 hover:border-slate-400'
              }`}
            >
              <span>{tab.label}</span>
              <span className="px-1.5 py-0.2 rounded-xs bg-black/10 dark:bg-white/10 text-[10px]">
                {tab.count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Compact Search & Registration Filter Strip */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
        <div className="md:col-span-6 relative">
          <Search className="w-4 h-4 text-sky-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => {
              setLocalSearch(e.target.value)
              updateSearch({ query: e.target.value, offset: 0 })
            }}
            placeholder="Cari trouble singkat, registrasi (PK-SAA), atau nomor AFML..."
            className="w-full pl-9 pr-8 py-2 text-xs font-mono rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
          />
          {localSearch && (
            <button
              type="button"
              onClick={() => {
                setLocalSearch('')
                updateSearch({ query: '', offset: 0 })
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="md:col-span-3">
          <select
            value={searchParams.aircraftRegistration || 'ALL'}
            onChange={(e) => updateSearch({ aircraftRegistration: e.target.value, offset: 0 })}
            className="w-full py-2 px-2.5 text-xs font-mono rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
          >
            <option value="ALL">ALL REGISTRATIONS</option>
            {(filterOptions?.registrations || []).map((reg) => (
              <option key={reg} value={reg}>
                {reg}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3 flex items-center gap-2">
          <input
            type="date"
            value={searchParams.startDate || ''}
            onChange={(e) => updateSearch({ startDate: e.target.value, offset: 0 })}
            title="Filter dari tanggal"
            className="flex-1 min-w-0 py-2 px-2 text-xs font-mono rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
          />
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleReset}
              title="Reset semua filter"
              className="p-2 rounded-sm border border-rose-300 dark:border-rose-900 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Results Count */}
      <div className="flex items-center justify-between text-xs font-mono text-slate-500 dark:text-slate-400">
        <div>
          ENTRIES: <strong className="text-slate-900 dark:text-slate-100">{logs.length}</strong> /{' '}
          <strong className="text-slate-900 dark:text-slate-100">{total}</strong>
        </div>
        {total > 0 && (
          <div>
            PAGE {currentPage} / {totalPages}
          </div>
        )}
      </div>

      {/* Content Grid */}
      {isLoading ? (
        <LoadingState message="Loading Minor / AFML logs..." />
      ) : isError ? (
        <div className="p-8 text-center rounded-sm border border-rose-300 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/20 space-y-3">
          <p className="text-xs font-mono text-rose-600 dark:text-rose-400">
            ERROR: GAGAL MEMUAT DATA MINOR LOG.
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-3 py-1.5 rounded-sm bg-rose-600 text-white text-xs font-mono uppercase"
          >
            COBA LAGI
          </button>
        </div>
      ) : logs.length === 0 ? (
        <div className="p-10 text-center rounded-sm border border-dashed border-slate-300 dark:border-[#243047] bg-white dark:bg-[#111622] space-y-3">
          <ClipboardList className="w-8 h-8 text-sky-500/70 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase font-mono">
            {hasActiveFilters ? 'Tidak ada Minor Log yang cocok' : 'Belum ada catatan Minor / AFML Log'}
          </h3>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {hasActiveFilters
              ? 'Coba ubah kata kunci pencarian, status OPEN/REOPEN, atau registrasi pesawat.'
              : 'Catat trouble ringan harian beserta registrasi pesawat, nomor AFML, status OPEN/REOPEN, dan lampiran foto/video.'}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={handleReset}
                className="px-3.5 py-1.5 rounded-sm border border-slate-300 dark:border-slate-700 text-xs font-mono uppercase text-slate-700 dark:text-slate-300 hover:border-sky-500"
              >
                RESET FILTER
              </button>
            ) : (
              <Link
                to="/minor/new"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-sky-500 hover:bg-sky-400 text-slate-950 font-mono text-xs font-bold uppercase tracking-wider transition"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>+ CATAT MINOR LOG PERTAMA</span>
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {logs.map((log) => (
            <MinorLogCard key={log.id} log={log} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-4 border-t border-slate-300 dark:border-[#1e2638]">
          <button
            type="button"
            disabled={offset === 0}
            onClick={() => updateSearch({ offset: Math.max(0, offset - limit) })}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-sky-500 disabled:opacity-40 transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>PREV</span>
          </button>
          <span className="text-xs font-mono text-slate-500">
            {currentPage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={offset + limit >= total}
            onClick={() => updateSearch({ offset: offset + limit })}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-sky-500 disabled:opacity-40 transition"
          >
            <span>NEXT</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
