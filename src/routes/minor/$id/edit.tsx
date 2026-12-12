import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { ArrowLeft, ClipboardList } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import MinorLogForm from '../../../components/MinorLogForm'
import LoadingState from '../../../components/LoadingState'
import {
  useMinorLog,
  useUpdateMinorLog,
  uploadPendingVideosForMinorLog,
  type VideoUploadProgress,
} from '../../../lib/minor-api-client'
import type { MinorLogFormPayload, PendingVideoUpload } from '../../../types/minor-log'
import { useToast } from '../../../components/Toast'

export const Route = createFileRoute('/minor/$id/edit')({
  component: EditMinorLogPage,
})

function EditMinorLogPage() {
  const { id } = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: log, isLoading, isError } = useMinorLog(id)
  const updateMutation = useUpdateMinorLog()
  const { success, error } = useToast()

  const [isSaving, setIsSaving] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<VideoUploadProgress | null>(null)

  if (isLoading) {
    return <LoadingState message="Memuat data Minor Log untuk diedit..." />
  }

  if (isError || !log) {
    return (
      <div className="p-8 text-center rounded-sm border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111622] space-y-4 my-6 font-mono">
        <p className="text-xs text-rose-500">MINOR LOG TIDAK DITEMUKAN.</p>
        <Link
          to="/minor"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-mono font-bold uppercase rounded-sm bg-sky-500 text-slate-950"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali ke Minor Log
        </Link>
      </div>
    )
  }

  const handleSubmit = async (
    payload: MinorLogFormPayload,
    pendingVideos: PendingVideoUpload[]
  ) => {
    setIsSaving(true)
    setUploadProgress(null)

    try {
      await updateMutation.mutateAsync({ id: log.id, data: payload })

      if (pendingVideos.length > 0) {
        await uploadPendingVideosForMinorLog(log.id, pendingVideos, (p) =>
          setUploadProgress(p)
        )
        pendingVideos.forEach((v) => URL.revokeObjectURL(v.previewUrl))
        await queryClient.invalidateQueries({ queryKey: ['minor-logs'] })
        await queryClient.invalidateQueries({ queryKey: ['minor-log', log.id] })
        await queryClient.invalidateQueries({ queryKey: ['minor-log-stats'] })
      }

      success(`Perubahan AFML ${payload.afmlNumber} (${payload.aircraftRegistration}) tersimpan!`)
      navigate({ to: '/minor/$id', params: { id: log.id } })
    } catch (err) {
      console.error(err)
      error(
        err instanceof Error ? err.message : 'Gagal menyimpan perubahan atau mengupload video.'
      )
    } finally {
      setIsSaving(false)
      setUploadProgress(null)
    }
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      <div className="border-b border-slate-300 dark:border-[#1e2638] pb-4">
        <Link
          to="/minor/$id"
          params={{ id: log.id }}
          className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-slate-500 hover:text-slate-900 dark:hover:text-white transition mb-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>[KEMBALI KE DETAIL]</span>
        </Link>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white uppercase font-sans flex items-center gap-2">
          <ClipboardList className="w-5 h-5 text-sky-500" />
          <span>Edit Minor Log — {log.aircraftRegistration}</span>
        </h1>
        <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
          AFML {log.afmlNumber} • UPDATE STATUS, TROUBLE, ATAU TAMBAH FOTO/VIDEO
        </p>
      </div>

      <MinorLogForm
        initialData={log}
        isEditMode={true}
        isSubmitting={isSaving || updateMutation.isPending}
        uploadProgress={uploadProgress}
        onSubmit={(payload, vids) => void handleSubmit(payload, vids)}
        onCancel={() => navigate({ to: '/minor/$id', params: { id: log.id } })}
      />
    </div>
  )
}
