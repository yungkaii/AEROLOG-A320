import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  Calendar,
  Camera,
  Film,
  Play,
  ArrowRight,
  FileText,
  ZoomIn,
  CircleDot,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react'
import type { MinorLogStatus, MinorLogWithMedia } from '../types/minor-log'
import { useUpdateMinorLogStatus } from '../lib/minor-api-client'
import { formatDuration } from '../lib/media-utils'
import { useToast } from './Toast'
import MinorMediaGallery from './MinorMediaGallery'

interface MinorLogCardProps {
  log: MinorLogWithMedia
}

export function getMinorStatusStyles(status: MinorLogStatus) {
  if (status === 'REOPEN') {
    return {
      badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/40',
      borderTop: 'border-t-2 border-t-rose-500',
      icon: RotateCcw,
    }
  }
  if (status === 'CLOSED') {
    return {
      badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/40',
      borderTop: 'border-t-2 border-t-emerald-500',
      icon: CheckCircle2,
    }
  }
  return {
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/40',
    borderTop: 'border-t-2 border-t-amber-500',
    icon: CircleDot,
  }
}

export default function MinorLogCard({ log }: MinorLogCardProps) {
  const [previewMediaId, setPreviewMediaId] = useState<string | null>(null)
  const updateStatusMutation = useUpdateMinorLogStatus()
  const { toast, error } = useToast()

  const statusStyle = getMinorStatusStyles(log.status)
  const StatusIcon = statusStyle.icon

  const photoCount = log.media.filter((m) => m.mediaType === 'image').length
  const videoCount = log.media.filter((m) => m.mediaType === 'video').length

  const formattedDate = (() => {
    try {
      const d = new Date(log.date)
      return d.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    } catch {
      return log.date
    }
  })()

  const handleQuickStatus = (nextStatus: MinorLogStatus) => {
    if (nextStatus === log.status) return
    updateStatusMutation.mutate(
      { id: log.id, status: nextStatus },
      {
        onSuccess: () => {
          toast(`Status ${log.aircraftRegistration} (${log.afmlNumber}) diubah ke ${nextStatus}`, 'info')
        },
        onError: () => {
          error('Gagal mengubah status AFML.')
        },
      }
    )
  }

  return (
    <div
      className={`group relative flex flex-col justify-between p-4 rounded-sm border border-slate-300 dark:border-[#1e2638] bg-white dark:bg-[#111622] hover:border-sky-500/80 transition-all duration-150 shadow-xs space-y-3 ${statusStyle.borderTop}`}
    >
      {/* Top Header: Registration, AFML Number, Status Badge */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-mono font-bold text-xs tracking-wider px-2 py-0.5 rounded-xs bg-slate-900 text-sky-400 dark:bg-[#141f30] dark:text-sky-400 border border-slate-700 dark:border-[#243752]">
            {log.aircraftRegistration}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-bold font-mono px-2 py-0.5 rounded-xs bg-slate-100 dark:bg-[#161d2a] text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-[#242e42]">
            <FileText className="w-3 h-3 text-sky-500" />
            <span>AFML {log.afmlNumber}</span>
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-mono font-bold uppercase border shrink-0 ${statusStyle.badge}`}
        >
          <StatusIcon className="w-3 h-3" />
          <span>{log.status}</span>
        </span>
      </div>

      {/* Date row */}
      <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-[#182030] pb-2">
        <div className="flex items-center gap-1">
          <Calendar className="w-3 h-3 text-slate-400" />
          <span>{formattedDate}</span>
        </div>

        {/* Quick 1-click Status Toggle Pills */}
        <div className="flex items-center gap-1">
          {(['OPEN', 'REOPEN', 'CLOSED'] as MinorLogStatus[]).map((st) => (
            <button
              key={st}
              type="button"
              disabled={updateStatusMutation.isPending}
              onClick={() => handleQuickStatus(st)}
              title={`Ubah status ke ${st}`}
              className={`px-1.5 py-0.5 rounded-xs text-[9px] font-mono font-bold uppercase transition ${
                log.status === st
                  ? st === 'REOPEN'
                    ? 'bg-rose-500 text-white'
                    : st === 'CLOSED'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-amber-500 text-slate-950'
                  : 'bg-slate-100 dark:bg-[#161d2a] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Short Trouble Text */}
      <div className="flex-1">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-line line-clamp-3">
          {log.trouble}
        </p>
      </div>

      {/* Photo & Video Thumbnail Strip */}
      {log.media.length > 0 && (
        <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
          {log.media.slice(0, 4).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreviewMediaId(item.id)}
              className="group/thumb relative w-14 h-10 rounded-xs overflow-hidden border border-slate-300 dark:border-slate-800 bg-slate-950 hover:border-sky-500 transition shrink-0 cursor-pointer"
              title={
                item.mediaType === 'video'
                  ? `Putar video (${formatDuration(item.duration)})`
                  : `Lihat foto: ${item.caption || item.fileName || 'Evidence'}`
              }
            >
              {item.mediaType === 'video' ? (
                <>
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.caption || 'Video'}
                      className="w-full h-full object-cover opacity-80"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-slate-900">
                      <Film className="w-3.5 h-3.5 text-sky-400" />
                    </div>
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-slate-950/35">
                    <Play className="w-3.5 h-3.5 text-sky-400 fill-current" />
                  </div>
                </>
              ) : (
                <>
                  <img
                    src={item.url || ''}
                    alt={item.caption || 'Foto'}
                    className="w-full h-full object-cover group-hover/thumb:scale-110 transition duration-200"
                  />
                  <div className="absolute inset-0 bg-slate-950/20 group-hover/thumb:bg-transparent flex items-center justify-center">
                    <ZoomIn className="w-3 h-3 text-sky-400 opacity-0 group-hover/thumb:opacity-100 transition" />
                  </div>
                </>
              )}
            </button>
          ))}
          {log.media.length > 4 && (
            <span className="text-[10px] font-mono text-slate-400">
              +{log.media.length - 4} lagi
            </span>
          )}
        </div>
      )}

      {/* Footer: Media Counts + View Detail */}
      <div className="pt-2.5 border-t border-slate-100 dark:border-[#182030] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          {photoCount > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-slate-100 dark:bg-[#161d2a] border border-slate-200 dark:border-[#222b3c]">
              <Camera className="w-3 h-3 text-sky-500" />
              <span>{photoCount}</span>
            </span>
          )}
          {videoCount > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-slate-100 dark:bg-[#161d2a] border border-slate-200 dark:border-[#222b3c]">
              <Film className="w-3 h-3 text-sky-500" />
              <span>{videoCount}</span>
            </span>
          )}
          {photoCount === 0 && videoCount === 0 && (
            <span className="text-[10px] text-slate-400">NO MEDIA</span>
          )}
        </div>

        <Link
          to="/minor/$id"
          params={{ id: log.id }}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-slate-300 dark:border-[#222b3e] bg-slate-100 dark:bg-[#161d2a] hover:border-sky-500 hover:text-sky-500 dark:hover:text-sky-400 text-slate-700 dark:text-slate-300 text-xs font-mono uppercase tracking-wider transition"
        >
          <span>DETAIL</span>
          <ArrowRight className="w-3 h-3" />
        </Link>
      </div>

      {/* Lightbox / Video Modal triggered directly from card thumbnails */}
      {previewMediaId && (
        <MinorMediaGallery
          media={log.media}
          hideGrid={true}
          initialOpenMediaId={previewMediaId}
          onCloseExternal={() => setPreviewMediaId(null)}
        />
      )}
    </div>
  )
}
