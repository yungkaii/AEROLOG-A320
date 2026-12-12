import React, { useState } from 'react'
import {
  Plane,
  FileText,
  Calendar,
  Save,
  AlertCircle,
  Loader2,
  CircleDot,
  RotateCcw,
  CheckCircle2,
  Film,
} from 'lucide-react'
import {
  A320_FLEET_DATA,
  BATIK_AIR_REGISTRATIONS,
  DEFAULT_AIRCRAFT_REGISTRATIONS,
  SUPER_AIR_JET_REGISTRATIONS,
} from '../lib/a320-data'
import {
  minorLogFormSchema,
  type MinorLogFormPayload,
  type MinorLogMediaItem,
  type MinorLogStatus,
  type MinorLogWithMedia,
  type PendingVideoUpload,
} from '../types/minor-log'
import MinorMediaUploader, { type NewMinorImageItem } from './MinorMediaUploader'
import type { VideoUploadProgress } from '../lib/minor-api-client'
import { useToast } from './Toast'

interface MinorLogFormProps {
  initialData?: MinorLogWithMedia
  isEditMode?: boolean
  isSubmitting?: boolean
  uploadProgress?: VideoUploadProgress | null
  onSubmit: (payload: MinorLogFormPayload, pendingVideos: PendingVideoUpload[]) => void
  onCancel?: () => void
}

const STATUS_CHOICES: {
  value: MinorLogStatus
  label: string
  desc: string
  activeClass: string
  icon: typeof CircleDot
}[] = [
  {
    value: 'OPEN',
    label: 'OPEN',
    desc: 'Trouble baru dibuka di AFML',
    activeClass:
      'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-amber-500/30',
    icon: CircleDot,
  },
  {
    value: 'REOPEN',
    label: 'REOPEN',
    desc: 'Trouble berulang / dibuka ulang',
    activeClass:
      'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300 ring-1 ring-rose-500/30',
    icon: RotateCcw,
  },
  {
    value: 'CLOSED',
    label: 'CLOSED',
    desc: 'Sudah selesai / close',
    activeClass:
      'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/30',
    icon: CheckCircle2,
  },
]

export default function MinorLogForm({
  initialData,
  isEditMode = false,
  isSubmitting = false,
  uploadProgress = null,
  onSubmit,
  onCancel,
}: MinorLogFormProps) {
  const { error: showError } = useToast()

  const [aircraftRegistration, setAircraftRegistration] = useState(
    initialData?.aircraftRegistration || DEFAULT_AIRCRAFT_REGISTRATIONS[0]
  )
  const [afmlNumber, setAfmlNumber] = useState(initialData?.afmlNumber || '')
  const [status, setStatus] = useState<MinorLogStatus>(initialData?.status || 'OPEN')
  const [date, setDate] = useState(
    initialData?.date || new Date().toISOString().split('T')[0]
  )
  const [trouble, setTrouble] = useState(initialData?.trouble || '')

  const [existingMedia, setExistingMedia] = useState<MinorLogMediaItem[]>(
    initialData?.media || []
  )
  const [newImages, setNewImages] = useState<NewMinorImageItem[]>([])
  const [pendingVideos, setPendingVideos] = useState<PendingVideoUpload[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()

    const rawPayload = {
      aircraftRegistration,
      afmlNumber,
      status,
      date,
      trouble,
      existingMediaIds: existingMedia.map((m) => m.id),
      newImages,
    }

    const parsed = minorLogFormSchema.safeParse(rawPayload)
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] || 'form')
        if (!nextErrors[key]) nextErrors[key] = issue.message
      }
      setErrors(nextErrors)
      showError('Lengkapi field wajib yang ditandai merah.')
      return
    }

    // Check inline photo payload size to avoid Vercel 4.5MB limit
    const totalImgChars = newImages.reduce((acc, img) => acc + (img.url?.length || 0), 0)
    if (totalImgChars > 3_700_000) {
      showError('Total ukuran foto terlalu besar untuk 1 kali simpan. Kurangi sebagian foto dulu.')
      return
    }

    setErrors({})
    onSubmit(parsed.data, pendingVideos)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5 max-w-4xl mx-auto">
      {/* Validation Error Summary */}
      {Object.keys(errors).length > 0 && (
        <div className="p-3.5 rounded-sm bg-rose-500/10 border border-rose-500/30 text-xs font-mono text-rose-700 dark:text-rose-300 space-y-1">
          <div className="flex items-center gap-2 font-bold uppercase tracking-wider">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>DATA BELUM LENGKAP</span>
          </div>
          <ul className="list-disc list-inside space-y-0.5 pl-1 text-[11px]">
            {Object.entries(errors).map(([k, msg]) => (
              <li key={k}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Main Card: Registrasi, Nomor AFML, Tanggal, Status Open/Reopen, Trouble Singkat */}
      <div className="p-4 sm:p-5 rounded-sm border border-slate-300 dark:border-[#1e2638] bg-white dark:bg-[#111622] shadow-xs space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#182030] pb-2.5">
          <div className="flex items-center gap-2 font-mono font-bold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300">
            <Plane className="w-4 h-4 text-sky-500" />
            <span>// IDENTITAS PESAWAT &amp; AFML</span>
          </div>
          <span className="text-[10px] font-mono text-sky-600 dark:text-sky-400 uppercase">
            QUICK MINOR LOG
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* 1. Registrasi Pesawat */}
          <div className="space-y-1.5">
            <label className="text-xs font-mono uppercase text-slate-600 dark:text-slate-300">
              REGISTRASI PESAWAT <span className="text-rose-500">*</span>
            </label>

            {/* Quick Fleet Picker */}
            <select
              disabled={isSubmitting}
              value={
                DEFAULT_AIRCRAFT_REGISTRATIONS.includes(aircraftRegistration)
                  ? aircraftRegistration
                  : ''
              }
              onChange={(e) => {
                if (e.target.value) setAircraftRegistration(e.target.value)
              }}
              className="w-full text-xs font-mono font-bold py-1.5 px-2 rounded-sm border border-sky-500/40 bg-sky-500/5 dark:bg-[#101a28] text-sky-700 dark:text-sky-400 focus:outline-none focus:border-sky-500 cursor-pointer"
            >
              <option value="">-- PILIH FLEET A320 --</option>
              <optgroup label={`SUPER AIR JET (${SUPER_AIR_JET_REGISTRATIONS.length} A/C)`}>
                {SUPER_AIR_JET_REGISTRATIONS.map((reg) => {
                  const info = A320_FLEET_DATA[reg]
                  return (
                    <option key={reg} value={reg}>
                      {reg} • SAJ {info?.effectivity ? `(EFF ${info.effectivity})` : ''}
                    </option>
                  )
                })}
              </optgroup>
              <optgroup label={`BATIK AIR (${BATIK_AIR_REGISTRATIONS.length} A/C)`}>
                {BATIK_AIR_REGISTRATIONS.map((reg) => (
                  <option key={reg} value={reg}>
                    {reg} • Batik Air
                  </option>
                ))}
              </optgroup>
            </select>

            <input
              type="text"
              list="minor-reg-suggestions"
              disabled={isSubmitting}
              value={aircraftRegistration}
              onChange={(e) => setAircraftRegistration(e.target.value.toUpperCase())}
              placeholder="Contoh: PK-SAA, PK-BKF"
              className={`w-full text-xs font-mono uppercase font-bold py-2 px-2.5 rounded-sm border ${
                errors.aircraftRegistration
                  ? 'border-rose-500'
                  : 'border-slate-300 dark:border-[#20293a]'
              } bg-slate-50 dark:bg-[#0c1018] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500`}
            />
            <datalist id="minor-reg-suggestions">
              {DEFAULT_AIRCRAFT_REGISTRATIONS.map((reg) => (
                <option key={reg} value={reg} />
              ))}
            </datalist>
          </div>

          {/* 2. Nomor AFML */}
          <div className="space-y-1.5">
            <label className="text-xs font-mono uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-sky-500" />
              <span>NOMOR AFML</span>
              <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              disabled={isSubmitting}
              value={afmlNumber}
              onChange={(e) => setAfmlNumber(e.target.value.toUpperCase())}
              placeholder="Contoh: 48210 / ITEM 2"
              className={`w-full text-sm font-mono uppercase font-bold py-2 px-3 rounded-sm border ${
                errors.afmlNumber
                  ? 'border-rose-500'
                  : 'border-slate-300 dark:border-[#20293a]'
              } bg-slate-50 dark:bg-[#0c1018] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500`}
            />
            <p className="text-[10px] font-mono text-slate-400">
              Nomor halaman / item Aircraft Flight &amp; Maintenance Log
            </p>
          </div>

          {/* 3. Tanggal */}
          <div className="space-y-1.5">
            <label className="text-xs font-mono uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-sky-500" />
              <span>TANGGAL</span>
              <span className="text-rose-500">*</span>
            </label>
            <input
              type="date"
              disabled={isSubmitting}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={`w-full text-sm font-mono py-2 px-3 rounded-sm border ${
                errors.date ? 'border-rose-500' : 'border-slate-300 dark:border-[#20293a]'
              } bg-slate-50 dark:bg-[#0c1018] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500`}
            />
          </div>
        </div>

        {/* 4. Keterangan Status: OPEN / REOPEN (+ CLOSED) */}
        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-[#182030]">
          <label className="text-xs font-mono uppercase text-slate-600 dark:text-slate-300">
            KETERANGAN STATUS AFML <span className="text-rose-500">*</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {STATUS_CHOICES.map((opt) => {
              const Icon = opt.icon
              const isSelected = status === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setStatus(opt.value)}
                  className={`p-3 rounded-sm border text-left transition flex items-start gap-2.5 ${
                    isSelected
                      ? opt.activeClass
                      : 'border-slate-300 dark:border-[#20293a] bg-slate-50 dark:bg-[#0c1018] text-slate-600 dark:text-slate-400 hover:border-slate-400'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-mono text-xs font-bold uppercase tracking-wider">
                      {opt.label}
                    </div>
                    <p className="text-[11px] opacity-80 mt-0.5">{opt.desc}</p>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* 5. Trouble Singkat */}
        <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-[#182030]">
          <label className="text-xs font-mono uppercase text-slate-600 dark:text-slate-300">
            TROUBLE SINGKAT <span className="text-rose-500">*</span>
          </label>
          <textarea
            rows={4}
            disabled={isSubmitting}
            value={trouble}
            onChange={(e) => setTrouble(e.target.value)}
            placeholder="Tulis keluhan / trouble singkat (misal: Reading light 14A inop, CB reset done, atau coffee maker fwd galley bocor halus...)"
            className={`w-full text-sm font-mono py-2.5 px-3 rounded-sm border ${
              errors.trouble ? 'border-rose-500' : 'border-slate-300 dark:border-[#20293a]'
            } bg-slate-50 dark:bg-[#0c1018] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 leading-relaxed`}
          />
        </div>
      </div>

      {/* Section 2: Upload Foto / Video */}
      <div className="p-4 sm:p-5 rounded-sm border border-slate-300 dark:border-[#1e2638] bg-white dark:bg-[#111622] shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#182030] pb-2.5">
          <div className="flex items-center gap-2 font-mono font-bold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300">
            <Film className="w-4 h-4 text-sky-500" />
            <span>// UPLOAD FOTO / VIDEO (OPSIONAL)</span>
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            {existingMedia.length + newImages.length + pendingVideos.length} LAMPIRAN
          </span>
        </div>

        <MinorMediaUploader
          existingMedia={existingMedia}
          onRemoveExisting={(id) => setExistingMedia((prev) => prev.filter((m) => m.id !== id))}
          newImages={newImages}
          onChangeNewImages={setNewImages}
          pendingVideos={pendingVideos}
          onChangePendingVideos={setPendingVideos}
          disabled={isSubmitting}
        />
      </div>

      {/* Live Video Chunk Upload Progress Banner */}
      {isSubmitting && uploadProgress && (
        <div className="p-4 rounded-sm border border-sky-500/50 bg-sky-500/10 space-y-2 font-mono">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 font-bold text-sky-600 dark:text-sky-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                UPLOADING VIDEO {uploadProgress.videoIndex}/{uploadProgress.totalVideos}:{' '}
                {uploadProgress.fileName}
              </span>
            </span>
            <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              {uploadProgress.percent}%
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-200 dark:bg-[#1e2638] rounded-xs overflow-hidden">
            <div
              className="h-full bg-sky-500 transition-all duration-200"
              style={{ width: `${Math.max(5, uploadProgress.percent)}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Chunk {uploadProgress.chunkIndex} / {uploadProgress.totalChunks} — jangan tutup halaman sampai selesai.
          </p>
        </div>
      )}

      {/* Form Actions */}
      <div className="flex items-center justify-end gap-3 pt-2">
        {onCancel && (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="px-4 py-2 text-xs font-mono font-medium uppercase rounded-sm border border-slate-300 dark:border-[#20293a] bg-white dark:bg-[#111622] hover:bg-slate-100 dark:hover:bg-[#161d2a] text-slate-700 dark:text-slate-300 disabled:opacity-50 transition"
          >
            BATAL
          </button>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="flex items-center gap-2 px-5 py-2 text-xs font-mono font-bold uppercase tracking-wider rounded-sm bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-slate-950 shadow-xs disabled:opacity-60 transition"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{uploadProgress ? 'UPLOADING VIDEO...' : 'MENYIMPAN...'}</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4 stroke-[2.5]" />
              <span>{isEditMode ? 'SIMPAN PERUBAHAN' : 'SIMPAN MINOR LOG'}</span>
            </>
          )}
        </button>
      </div>
    </form>
  )
}
