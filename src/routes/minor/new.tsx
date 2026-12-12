import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { ArrowLeft, ClipboardList } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import MinorLogForm from '../../components/MinorLogForm'
import {
  useCreateMinorLog,
  uploadPendingVideosForMinorLog,
  type VideoUploadProgress,
} from '../../lib/minor-api-client'
import type { MinorLogFormPayload, PendingVideoUpload } from '../../types/minor-log'
import { useToast } from '../../components/Toast'

export const Route = createFileRoute('/minor/new')({
  component: NewMinorLogPage,
})

function NewMinorLogPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const createMutation = useCreateMinorLog()
  const { success, error } = useToast()

  const [isSaving, setIsSaving] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<VideoUploadProgress | null>(null)

  const handleSubmit = async (
    payload: MinorLogFormPayload,
    pendingVideos: PendingVideoUpload[]
  ) => {
    setIsSaving(true)
    setUploadProgress(null)

    try {
      const created = await createMutation.mutateAsync(payload)

      if (pendingVideos.length > 0) {
        await uploadPendingVideosForMinorLog(created.id, pendingVideos, (p) =>
          setUploadProgress(p)
        )
        // Revoke local object preview URLs
        pendingVideos.forEach((v) => URL.revokeObjectURL(v.previewUrl))
        await queryClient.invalidateQueries({ queryKey: ['minor-logs'] })
        await queryClient.invalidateQueries({ queryKey: ['minor-log', created.id] })
        await queryClient.invalidateQueries({ queryKey: ['minor-log-stats'] })
      }

      success(`Minor Log ${created.aircraftRegistration} (AFML ${created.afmlNumber}) tersimpan!`)
      navigate({ to: '/minor/$id', params: { id: created.id } })
    } catch (err) {
      console.error(err)
      error(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan Minor Log atau mengupload video.'
      )
    } finally {
      setIsSaving(false)
      setUploadProgress(null)
    }
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-300 dark:border-[#1e2638] pb-4">
        <div>
          <Link
            to="/minor"
            className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-slate-500 hover:text-slate-900 dark:hover:text-white transition mb-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>[KEMBALI KE MINOR LOG]</span>
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white uppercase font-sans flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-sky-500" />
            <span>Catat Minor / AFML Log</span>
          </h1>
          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
            INPUT CEPAT TROUBLE RINGAN • REGISTRASI • NOMOR AFML • OPEN/REOPEN • FOTO/VIDEO
          </p>
        </div>
      </div>

      <MinorLogForm
        isSubmitting={isSaving || createMutation.isPending}
        uploadProgress={uploadProgress}
        onSubmit={(payload, vids) => void handleSubmit(payload, vids)}
        onCancel={() => navigate({ to: '/minor' })}
      />
    </div>
  )
}
