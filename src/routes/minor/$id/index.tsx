import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import {
  ArrowLeft,
  Edit,
  Trash2,
  Printer,
  Calendar,
  FileText,
  Clock,
  Film,
  Copy,
  Check,
} from 'lucide-react'
import {
  useMinorLog,
  useDeleteMinorLog,
  useUpdateMinorLogStatus,
} from '../../../lib/minor-api-client'
import type { MinorLogStatus } from '../../../types/minor-log'
import { getMinorStatusStyles } from '../../../components/MinorLogCard'
import MinorMediaGallery from '../../../components/MinorMediaGallery'
import ConfirmationModal from '../../../components/ConfirmationModal'
import LoadingState from '../../../components/LoadingState'
import { useToast } from '../../../components/Toast'

export const Route = createFileRoute('/minor/$id/')({
  component: MinorLogDetailPage,
})

function MinorLogDetailPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const { data: log, isLoading, isError } = useMinorLog(id)
  const deleteMutation = useDeleteMinorLog()
  const statusMutation = useUpdateMinorLogStatus()
  const { success, error, toast } = useToast()

  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [copied, setCopied] = useState(false)

  if (isLoading) {
    return <LoadingState message="Memuat detail Minor / AFML Log..." />
  }

  if (isError || !log) {
    return (
      <div className="p-8 text-center rounded-sm border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111622] space-y-4 my-6 font-mono">
        <div className="text-[10px] tracking-widest text-rose-500 uppercase">
          // [NOT FOUND] RECORD NULL
        </div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Minor Log Tidak Ditemukan
        </h2>
        <Link
          to="/minor"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-mono font-bold uppercase rounded-sm bg-sky-500 hover:bg-sky-400 text-slate-950 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali ke Minor Log
        </Link>
      </div>
    )
  }

  const statusStyle = getMinorStatusStyles(log.status)
  const StatusIcon = statusStyle.icon

  const formattedDate = (() => {
    try {
      return new Date(log.date).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    } catch {
      return log.date
    }
  })()

  const handleCopySummary = () => {
    const text = `[MINOR / AFML LOG]
A/C: ${log.aircraftRegistration}
AFML: ${log.afmlNumber}
STATUS: ${log.status}
DATE: ${log.date}
TROUBLE: ${log.trouble}`
    navigator.clipboard.writeText(text)
    setCopied(true)
    toast('Ringkasan AFML disalin ke clipboard!', 'info')
    setTimeout(() => setCopied(false), 2000)
  }

  const handlePrint = () => {
    window.print()
  }

  const handleStatusChange = (next: MinorLogStatus) => {
    if (next === log.status) return
    statusMutation.mutate(
      { id: log.id, status: next },
      {
        onSuccess: () => toast(`Status diubah ke ${next}`, 'info'),
        onError: () => error('Gagal mengubah status.'),
      }
    )
  }

  const handleDeleteConfirm = () => {
    deleteMutation.mutate(log.id, {
      onSuccess: () => {
        success('Minor Log berhasil dihapus.')
        navigate({ to: '/minor' })
      },
      onError: () => {
        error('Gagal menghapus Minor Log.')
      },
    })
  }

  return (
    <div className="space-y-5 max-w-4xl mx-auto animate-in fade-in duration-200">
      {/* Printable Sheet Header (Only visible when printing) */}
      <div className="hidden print-only mb-6 border-b-2 border-slate-900 pb-4 text-left">
        <h1 className="text-xl font-bold font-mono">AIRBUS A320 MINOR / AFML MAINTENANCE LOG SHEET</h1>
        <p className="text-xs text-slate-600 font-mono mt-0.5">
          AFML: {log.afmlNumber} • A/C: {log.aircraftRegistration} • Record ID: {log.id} • Printed:{' '}
          {new Date().toLocaleString()}
        </p>
      </div>

      {/* Top Toolbar (Hidden when printing) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-300 dark:border-[#1e2638] pb-4 no-print">
        <Link
          to="/minor"
          className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-slate-500 hover:text-slate-900 dark:hover:text-white transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>[KEMBALI KE MINOR LOG]</span>
        </Link>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleCopySummary}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-sky-500 transition"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copied ? 'COPIED' : 'COPY'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            title="Print technical sheet (A4 formatted)"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] text-slate-700 dark:text-slate-300 hover:border-sky-500 transition"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">PRINT SHEET</span>
          </button>

          <Link
            to="/minor/$id/edit"
            params={{ id: log.id }}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-mono font-bold uppercase tracking-wider rounded-sm bg-sky-500 hover:bg-sky-400 text-slate-950 shadow-xs transition"
          >
            <Edit className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>EDIT</span>
          </Link>

          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase rounded-sm border border-rose-300 dark:border-rose-900/60 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">HAPUS</span>
          </button>
        </div>
      </div>

      {/* Main Info Card */}
      <div
        className={`p-5 rounded-sm border border-slate-300 dark:border-[#1e2638] bg-white dark:bg-[#111622] shadow-xs space-y-4 ${statusStyle.borderTop}`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="font-mono text-lg font-bold px-3 py-1 rounded-xs bg-slate-900 text-sky-400 dark:bg-[#141f30] border border-slate-700 dark:border-[#243752]">
              {log.aircraftRegistration}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold px-2.5 py-1 rounded-xs bg-slate-100 dark:bg-[#161d2a] text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-[#222b3c]">
              <FileText className="w-3.5 h-3.5 text-sky-500" />
              <span>AFML {log.afmlNumber}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-500 dark:text-slate-400">
              <Calendar className="w-3.5 h-3.5" />
              <span>{formattedDate}</span>
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xs text-xs font-mono font-bold uppercase border self-start sm:self-auto ${statusStyle.badge}`}
          >
            <StatusIcon className="w-3.5 h-3.5" />
            <span>{log.status}</span>
          </span>
        </div>

        {/* Quick Status Switcher (Hidden when printing) */}
        <div className="flex items-center justify-between flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-[#182030] no-print">
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400">
            // UBAH KETERANGAN STATUS CEPAT
          </span>
          <div className="flex items-center gap-1.5">
            {(['OPEN', 'REOPEN', 'CLOSED'] as MinorLogStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                disabled={statusMutation.isPending}
                onClick={() => handleStatusChange(st)}
                className={`px-2.5 py-1 rounded-xs text-[11px] font-mono font-bold uppercase border transition ${
                  log.status === st
                    ? st === 'REOPEN'
                      ? 'bg-rose-500 border-rose-500 text-white'
                      : st === 'CLOSED'
                        ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                        : 'bg-amber-500 border-amber-500 text-slate-950'
                    : 'border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Trouble Singkat */}
        <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-[#182030]">
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400">
            // TROUBLE SINGKAT
          </span>
          <div className="p-3.5 rounded-xs bg-slate-50 dark:bg-[#0c1018] border border-slate-200 dark:border-[#1a2334] text-sm font-mono text-slate-900 dark:text-slate-100 whitespace-pre-line leading-relaxed">
            {log.trouble}
          </div>
        </div>
      </div>

      {/* Photo & Video Media Gallery */}
      <div className="p-5 rounded-sm border border-slate-300 dark:border-[#1e2638] bg-white dark:bg-[#111622] shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#182030] pb-2.5">
          <div className="flex items-center gap-2 font-mono font-bold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300">
            <Film className="w-4 h-4 text-sky-500" />
            <span>// DOKUMENTASI FOTO &amp; VIDEO</span>
          </div>
          <span className="text-xs font-mono text-slate-400">{log.media.length} LAMPIRAN</span>
        </div>

        <MinorMediaGallery media={log.media} />
      </div>

      {/* Audit Timestamps */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-sm border border-slate-300 dark:border-[#1e2638] bg-slate-50 dark:bg-[#0c1018] text-[10px] text-slate-400 font-mono">
        <div className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" />
          <span>CREATED: {new Date(log.createdAt).toLocaleString('en-GB')}</span>
        </div>
        <div>
          <span>UPDATED: {new Date(log.updatedAt).toLocaleString('en-GB')}</span>
        </div>
      </div>

      <ConfirmationModal
        isOpen={showDeleteModal}
        title="Hapus Minor / AFML Log ini?"
        message={`Catatan AFML ${log.afmlNumber} (${log.aircraftRegistration}) beserta semua lampiran foto dan videonya akan dihapus permanen.`}
        confirmText="Hapus Log"
        cancelText="Batal"
        isLoading={deleteMutation.isPending}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setShowDeleteModal(false)}
      />
    </div>
  )
}
