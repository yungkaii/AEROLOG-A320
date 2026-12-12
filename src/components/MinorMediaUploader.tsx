import { useRef, useState } from 'react'
import {
  UploadCloud,
  Trash2,
  Loader2,
  Film,
  Image as ImageIcon,
  Play,
  Info,
} from 'lucide-react'
import { compressAndResizeImage, formatFileSize } from '../lib/image-utils'
import {
  MAX_VIDEO_FILE_SIZE_BYTES,
  extractVideoMetadata,
  formatDuration,
  inferVideoMimeType,
  isImageFile,
  isVideoFile,
} from '../lib/media-utils'
import type {
  MinorLogMediaItem,
  PendingVideoUpload,
} from '../types/minor-log'
import { useToast } from './Toast'

export interface NewMinorImageItem {
  id: string
  url: string
  caption: string
  fileName?: string
  fileSize?: number
  mimeType?: string
}

interface MinorMediaUploaderProps {
  existingMedia: MinorLogMediaItem[]
  onRemoveExisting: (id: string) => void
  newImages: NewMinorImageItem[]
  onChangeNewImages: (images: NewMinorImageItem[]) => void
  pendingVideos: PendingVideoUpload[]
  onChangePendingVideos: (videos: PendingVideoUpload[]) => void
  disabled?: boolean
}

export default function MinorMediaUploader({
  existingMedia,
  onRemoveExisting,
  newImages,
  onChangeNewImages,
  pendingVideos,
  onChangePendingVideos,
  disabled = false,
}: MinorMediaUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const { error, success } = useToast()

  const totalCount = existingMedia.length + newImages.length + pendingVideos.length
  const MAX_TOTAL_ITEMS = 12

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || disabled) return

    setIsProcessing(true)
    const addedImages: NewMinorImageItem[] = []
    const addedVideos: PendingVideoUpload[] = []

    try {
      let currentTotal = totalCount

      for (let i = 0; i < files.length; i++) {
        if (currentTotal >= MAX_TOTAL_ITEMS) {
          error(`Maksimal ${MAX_TOTAL_ITEMS} foto/video per catatan.`)
          break
        }

        const file = files[i]

        if (isVideoFile(file)) {
          if (file.size > MAX_VIDEO_FILE_SIZE_BYTES) {
            error(
              `Video "${file.name}" terlalu besar (${formatFileSize(file.size)}). Maksimal 20 MB per klip.`
            )
            continue
          }

          const meta = await extractVideoMetadata(file)
          const previewUrl = URL.createObjectURL(file)
          addedVideos.push({
            localId: `vid_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            file,
            previewUrl,
            thumbnailUrl: meta.thumbnailUrl,
            caption: '',
            fileName: file.name,
            fileSize: file.size,
            mimeType: inferVideoMimeType(file),
            duration: meta.duration,
          })
          currentTotal++
        } else if (isImageFile(file)) {
          const compressed = await compressAndResizeImage(file)
          addedImages.push({
            id: `mm_img_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            url: compressed.url,
            caption: '',
            fileName: compressed.fileName,
            fileSize: compressed.fileSize,
            mimeType: compressed.mimeType,
          })
          currentTotal++
        } else {
          error(`File tidak didukung: ${file.name} (hanya foto atau video)`)
        }
      }

      if (addedImages.length > 0) {
        onChangeNewImages([...newImages, ...addedImages])
      }
      if (addedVideos.length > 0) {
        onChangePendingVideos([...pendingVideos, ...addedVideos])
      }

      const summary: string[] = []
      if (addedImages.length > 0) summary.push(`${addedImages.length} foto`)
      if (addedVideos.length > 0) summary.push(`${addedVideos.length} video`)
      if (summary.length > 0) {
        success(`Ditambahkan: ${summary.join(' & ')}`)
      }
    } catch (err) {
      console.error(err)
      error('Gagal memproses file foto/video. Silakan coba lagi.')
    } finally {
      setIsProcessing(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleRemoveNewImage = (id: string) => {
    onChangeNewImages(newImages.filter((img) => img.id !== id))
  }

  const handleUpdateNewImageCaption = (id: string, caption: string) => {
    onChangeNewImages(newImages.map((img) => (img.id === id ? { ...img, caption } : img)))
  }

  const handleRemovePendingVideo = (localId: string) => {
    const target = pendingVideos.find((v) => v.localId === localId)
    if (target) {
      URL.revokeObjectURL(target.previewUrl)
    }
    onChangePendingVideos(pendingVideos.filter((v) => v.localId !== localId))
  }

  const handleUpdatePendingVideoCaption = (localId: string, caption: string) => {
    onChangePendingVideos(
      pendingVideos.map((v) => (v.localId === localId ? { ...v, caption } : v))
    )
  }

  return (
    <div className="space-y-4">
      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled) setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          void handleFiles(e.dataTransfer.files)
        }}
        onClick={() => !disabled && fileInputRef.current?.click()}
        className={`relative cursor-pointer border-2 border-dashed rounded-sm p-5 transition flex flex-col items-center justify-center text-center ${
          disabled ? 'opacity-50 cursor-not-allowed' : ''
        } ${
          dragOver
            ? 'border-sky-500 bg-sky-500/5'
            : 'border-slate-300 dark:border-slate-800 hover:border-sky-500/60 bg-white/40 dark:bg-[#0c1018]/50'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          disabled={disabled}
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />

        <div className="w-10 h-10 rounded-sm bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 flex items-center justify-center text-sky-500 mb-2">
          {isProcessing ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <UploadCloud className="w-5 h-5" />
          )}
        </div>

        <div className="text-[10px] font-mono tracking-widest text-slate-400 dark:text-slate-500 uppercase mb-0.5">
          // PHOTO &amp; VIDEO EVIDENCE
        </div>
        <p className="text-sm font-bold text-slate-900 dark:text-slate-200">
          {isProcessing ? 'Memproses foto / video...' : 'Upload Foto atau Video'}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
          Tap untuk pilih dari galeri/kamera atau drag &amp; drop ke sini
        </p>
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500 font-mono flex-wrap justify-center">
          <Info className="w-3 h-3 text-sky-500 shrink-0" />
          <span>Foto (JPG/PNG/WEBP auto-compress) • Video (MP4/MOV/WEBM maks 20 MB)</span>
        </div>
      </div>

      {/* Combined Previews Grid */}
      {totalCount > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {/* Existing Saved Media (in Edit Mode) */}
          {existingMedia.map((item) => (
            <div
              key={item.id}
              className="relative rounded-sm border border-slate-300 dark:border-slate-800 bg-white dark:bg-[#111622] overflow-hidden shadow-xs flex flex-col"
            >
              <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden border-b border-slate-200 dark:border-slate-800">
                {item.mediaType === 'video' ? (
                  item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.caption || item.fileName || 'Video'}
                      className="w-full h-full object-cover opacity-85"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-slate-400 font-mono text-[10px]">
                      <Film className="w-6 h-6 text-sky-400" />
                      <span>SAVED VIDEO</span>
                    </div>
                  )
                ) : (
                  <img
                    src={item.url || ''}
                    alt={item.caption || 'Foto'}
                    className="w-full h-full object-cover"
                  />
                )}

                {/* Media type badge */}
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-bold bg-slate-950/85 text-sky-400 border border-sky-500/30">
                  {item.mediaType === 'video' ? (
                    <>
                      <Play className="w-2.5 h-2.5 fill-current" />
                      <span>VIDEO {item.duration ? formatDuration(item.duration) : ''}</span>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-2.5 h-2.5" />
                      <span>FOTO</span>
                    </>
                  )}
                </span>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onRemoveExisting(item.id)}
                  title="Hapus media ini"
                  className="absolute top-2 right-2 p-1.5 rounded-sm bg-slate-950/80 hover:bg-rose-600 text-slate-200 hover:text-white transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>

                {item.fileSize && (
                  <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-xs text-[10px] font-mono bg-slate-950/80 text-slate-300 border border-slate-800">
                    {formatFileSize(item.fileSize)}
                  </span>
                )}
              </div>
              <div className="p-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {item.caption || item.fileName || 'Saved attachment'}
              </div>
            </div>
          ))}

          {/* Newly Added Photos */}
          {newImages.map((img) => (
            <div
              key={img.id}
              className="relative rounded-sm border border-sky-500/40 bg-white dark:bg-[#111622] overflow-hidden shadow-xs flex flex-col"
            >
              <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden border-b border-slate-200 dark:border-slate-800">
                <img
                  src={img.url}
                  alt={img.caption || 'New photo'}
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-bold bg-slate-950/85 text-emerald-400 border border-emerald-500/30">
                  <ImageIcon className="w-2.5 h-2.5" />
                  <span>NEW FOTO</span>
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemoveNewImage(img.id)}
                  title="Hapus foto"
                  className="absolute top-2 right-2 p-1.5 rounded-sm bg-slate-950/80 hover:bg-rose-600 text-slate-200 hover:text-white transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                {img.fileSize && (
                  <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-xs text-[10px] font-mono bg-slate-950/80 text-slate-300 border border-slate-800">
                    {formatFileSize(img.fileSize)}
                  </span>
                )}
              </div>
              <div className="p-2">
                <input
                  type="text"
                  disabled={disabled}
                  value={img.caption}
                  onChange={(e) => handleUpdateNewImageCaption(img.id, e.target.value)}
                  placeholder="Keterangan singkat (opsional)..."
                  className="w-full text-[11px] font-mono py-1 px-2 rounded-xs border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1018] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>
          ))}

          {/* Newly Staged Videos */}
          {pendingVideos.map((vid) => (
            <div
              key={vid.localId}
              className="relative rounded-sm border border-sky-500/50 bg-white dark:bg-[#111622] overflow-hidden shadow-xs flex flex-col"
            >
              <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden border-b border-slate-200 dark:border-slate-800">
                <video
                  src={vid.previewUrl}
                  poster={vid.thumbnailUrl || undefined}
                  controls
                  playsInline
                  preload="metadata"
                  className="w-full h-full object-contain bg-black"
                />
                <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-bold bg-slate-950/85 text-sky-400 border border-sky-500/40">
                  <Film className="w-2.5 h-2.5" />
                  <span>VIDEO {vid.duration ? formatDuration(vid.duration) : ''}</span>
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemovePendingVideo(vid.localId)}
                  title="Hapus video"
                  className="absolute top-2 right-2 p-1.5 rounded-sm bg-slate-950/85 hover:bg-rose-600 text-slate-200 hover:text-white transition z-10"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <span className="pointer-events-none absolute bottom-10 left-2 px-1.5 py-0.5 rounded-xs text-[10px] font-mono bg-slate-950/80 text-slate-300 border border-slate-800">
                  {formatFileSize(vid.fileSize)}
                </span>
              </div>
              <div className="p-2">
                <input
                  type="text"
                  disabled={disabled}
                  value={vid.caption}
                  onChange={(e) => handleUpdatePendingVideoCaption(vid.localId, e.target.value)}
                  placeholder={`Keterangan video (${vid.fileName})...`}
                  className="w-full text-[11px] font-mono py-1 px-2 rounded-xs border border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1018] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
