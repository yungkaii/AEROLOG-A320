import { useState, useEffect } from 'react'
import {
  Play,
  Film,
  ZoomIn,
  X,
  Loader2,
  Download,
  AlertCircle,
  FileImage,
} from 'lucide-react'
import type { MinorLogMediaItem } from '../types/minor-log'
import type { TroubleshootingImageItem } from '../types/techlog'
import { formatFileSize } from '../lib/image-utils'
import {
  formatDuration,
  getCachedVideoBlobUrl,
  loadChunkedVideoBlobUrl,
} from '../lib/media-utils'
import { getMinorMediaChunkFn } from '../server/minor-log'
import ImageGallery from './ImageGallery'

interface MinorMediaGalleryProps {
  media: MinorLogMediaItem[]
  hideGrid?: boolean
  initialOpenMediaId?: string | null
  onCloseExternal?: () => void
}

export default function MinorMediaGallery({
  media,
  hideGrid = false,
  initialOpenMediaId = null,
  onCloseExternal,
}: MinorMediaGalleryProps) {
  const photos = media.filter((m) => m.mediaType === 'image' && m.url)
  const photoGalleryItems: TroubleshootingImageItem[] = photos.map((p) => ({
    id: p.id,
    caption: p.caption || p.fileName || 'Evidence Photo',
    url: p.url || '',
    fileName: p.fileName || undefined,
    fileSize: p.fileSize || undefined,
    mimeType: p.mimeType || undefined,
    createdAt: p.createdAt,
  }))

  const [lightboxPhotoIdx, setLightboxPhotoIdx] = useState<number | null>(null)
  const [activeVideo, setActiveVideo] = useState<MinorLogMediaItem | null>(null)
  const [videoBlobUrl, setVideoBlobUrl] = useState<string | null>(null)
  const [videoLoadProgress, setVideoLoadProgress] = useState<{ loaded: number; total: number } | null>(
    null
  )
  const [videoError, setVideoError] = useState<string | null>(null)

  // Support programmatic opening from a card thumbnail
  useEffect(() => {
    if (!initialOpenMediaId) return
    const target = media.find((m) => m.id === initialOpenMediaId)
    if (!target) return
    if (target.mediaType === 'video') {
      openVideoModal(target)
    } else {
      const idx = photos.findIndex((p) => p.id === target.id)
      if (idx >= 0) setLightboxPhotoIdx(idx)
    }
  }, [initialOpenMediaId])

  // Escape closes video modal
  useEffect(() => {
    if (!activeVideo) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeVideoModal()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeVideo])

  const openVideoModal = (item: MinorLogMediaItem) => {
    setActiveVideo(item)
    setVideoError(null)
    const cached = getCachedVideoBlobUrl(item.id)
    if (cached) {
      setVideoBlobUrl(cached)
      setVideoLoadProgress(null)
      return
    }

    setVideoBlobUrl(null)
    setVideoLoadProgress({ loaded: 0, total: Math.max(1, item.chunkCount) })

    loadChunkedVideoBlobUrl(
      item.id,
      item.chunkCount,
      item.mimeType || 'video/mp4',
      async (chunkIndex) => {
        const res = await getMinorMediaChunkFn({
          data: { mediaId: item.id, chunkIndex },
        })
        return res.data
      },
      (loaded, total) => setVideoLoadProgress({ loaded, total })
    )
      .then((blobUrl) => {
        setVideoBlobUrl(blobUrl)
        setVideoLoadProgress(null)
      })
      .catch((err) => {
        console.error('Failed to load video chunks:', err)
        setVideoError('Gagal memuat video dari server. Silakan coba lagi.')
        setVideoLoadProgress(null)
      })
  }

  const closeVideoModal = () => {
    setActiveVideo(null)
    setVideoBlobUrl(null)
    setVideoLoadProgress(null)
    setVideoError(null)
    onCloseExternal?.()
  }

  const handleOpenItem = (item: MinorLogMediaItem) => {
    if (item.mediaType === 'video') {
      openVideoModal(item)
    } else {
      const idx = photos.findIndex((p) => p.id === item.id)
      if (idx >= 0) setLightboxPhotoIdx(idx)
    }
  }

  if (!media || media.length === 0) {
    if (hideGrid) return null
    return (
      <div className="p-6 text-center rounded-sm border border-dashed border-slate-300 dark:border-slate-800 bg-white/50 dark:bg-[#0c1018]/50 text-xs text-slate-400 font-mono">
        <FileImage className="w-5 h-5 mx-auto mb-2 text-slate-500 opacity-60" />
        // TIDAK ADA LAMPIRAN FOTO ATAU VIDEO
      </div>
    )
  }

  return (
    <div>
      {!hideGrid && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {media.map((item, idx) => (
            <div
              key={item.id || idx}
              role="button"
              tabIndex={0}
              onClick={() => handleOpenItem(item)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  handleOpenItem(item)
                }
              }}
              className="group relative text-left cursor-pointer rounded-sm border border-slate-300 dark:border-slate-800 bg-slate-950 overflow-hidden shadow-xs hover:border-sky-500/80 transition"
            >
              <div className="aspect-[4/3] w-full overflow-hidden flex items-center justify-center bg-slate-950 relative">
                {item.mediaType === 'video' ? (
                  <>
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.caption || item.fileName || 'Video evidence'}
                        className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition duration-300"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-slate-400 font-mono text-xs">
                        <Film className="w-8 h-8 text-sky-400" />
                        <span>VIDEO CLIP</span>
                      </div>
                    )}
                    {/* Center Play Button Overlay */}
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/30 group-hover:bg-slate-950/15 transition">
                      <div className="w-12 h-12 rounded-full bg-sky-500/90 group-hover:bg-sky-400 text-slate-950 flex items-center justify-center shadow-lg transition group-hover:scale-110">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </div>
                    </div>
                    {/* Duration badge */}
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-slate-950/85 text-sky-400 border border-sky-500/40 text-[10px] font-mono font-bold">
                      <Film className="w-3 h-3" />
                      <span>VIDEO {item.duration ? formatDuration(item.duration) : ''}</span>
                    </span>
                  </>
                ) : (
                  <>
                    <img
                      src={item.url || ''}
                      alt={item.caption || `Foto ${idx + 1}`}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      loading="lazy"
                    />
                    <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition duration-150 flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-slate-950/80 text-sky-400 border border-sky-500/40 text-[10px] font-mono">
                      <ZoomIn className="w-3 h-3" />
                      <span>INSPECT</span>
                    </div>
                  </>
                )}
              </div>

              {/* Bottom caption bar */}
              <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-slate-950/95 via-slate-950/80 to-transparent flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono text-slate-200 truncate">
                  {item.caption || item.fileName || (item.mediaType === 'video' ? 'Video Evidence' : 'Foto Evidence')}
                </span>
                {item.fileSize && (
                  <span className="text-[9px] font-mono text-slate-400 shrink-0">
                    {formatFileSize(item.fileSize)}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Photo Zoom Lightbox (reuses AEROLOG optical lightbox) */}
      {lightboxPhotoIdx !== null && photoGalleryItems.length > 0 && (
        <ImageGallery
          images={photoGalleryItems}
          initialOpenIndex={lightboxPhotoIdx}
          onClose={() => {
            setLightboxPhotoIdx(null)
            onCloseExternal?.()
          }}
          hideGrid={true}
          readOnly={true}
        />
      )}

      {/* Video Inspection Modal */}
      {activeVideo && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 backdrop-blur-md animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
        >
          {/* Top Bar */}
          <div className="shrink-0 w-full px-4 py-3 bg-[#0a0d14] border-b border-slate-800 flex items-center justify-between gap-3 text-white">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-sky-500/15 text-sky-400 border border-sky-500/40 text-[11px] font-mono font-bold uppercase shrink-0">
                <Film className="w-3.5 h-3.5" />
                <span>VIDEO</span>
              </span>
              <span className="text-xs font-mono text-slate-200 truncate">
                {activeVideo.caption || activeVideo.fileName || 'Video Evidence'}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {videoBlobUrl && (
                <a
                  href={videoBlobUrl}
                  download={activeVideo.fileName || `aerolog_video_${activeVideo.id}.mp4`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 text-xs font-mono transition"
                  title="Download video"
                >
                  <Download className="w-3.5 h-3.5 text-sky-400" />
                  <span className="hidden sm:inline">DOWNLOAD</span>
                </a>
              )}
              <button
                type="button"
                onClick={closeVideoModal}
                className="p-1.5 rounded-sm bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700 transition"
                title="Close (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Center Video Viewport */}
          <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
            {videoError ? (
              <div className="max-w-md p-6 rounded-sm border border-rose-800 bg-rose-950/40 text-center space-y-3 font-mono">
                <AlertCircle className="w-7 h-7 text-rose-400 mx-auto" />
                <p className="text-xs text-rose-200">{videoError}</p>
                <button
                  type="button"
                  onClick={() => openVideoModal(activeVideo)}
                  className="px-3.5 py-1.5 rounded-sm bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold uppercase"
                >
                  COBA LAGI
                </button>
              </div>
            ) : videoBlobUrl ? (
              <video
                src={videoBlobUrl}
                poster={activeVideo.thumbnailUrl || undefined}
                controls
                autoPlay
                playsInline
                className="max-w-full max-h-[78vh] rounded-sm border border-slate-800 bg-black shadow-2xl"
              />
            ) : (
              <div className="w-full max-w-sm p-6 rounded-sm border border-slate-800 bg-[#111622] text-center space-y-3 font-mono">
                <Loader2 className="w-7 h-7 text-sky-400 animate-spin mx-auto" />
                <div className="text-xs font-bold text-slate-100 uppercase">
                  Memuat Video Evidence...
                </div>
                {videoLoadProgress && (
                  <>
                    <div className="w-full h-1.5 bg-slate-800 rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-sky-500 transition-all duration-200"
                        style={{
                          width: `${Math.max(
                            8,
                            Math.round((videoLoadProgress.loaded / videoLoadProgress.total) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Chunk {videoLoadProgress.loaded} / {videoLoadProgress.total} (
                      {Math.round((videoLoadProgress.loaded / videoLoadProgress.total) * 100)}%)
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Bottom Metadata Bar */}
          <div className="shrink-0 px-4 py-2 bg-[#0a0d14] border-t border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span className="truncate">{activeVideo.fileName || activeVideo.id}</span>
            <div className="flex items-center gap-3 shrink-0">
              {activeVideo.duration != null && <span>DUR: {formatDuration(activeVideo.duration)}</span>}
              {activeVideo.fileSize != null && <span>SIZE: {formatFileSize(activeVideo.fileSize)}</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
