import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getMinorLogStatsFn,
  searchMinorLogsFn,
  getMinorLogByIdFn,
  createMinorLogFn,
  updateMinorLogFn,
  updateMinorLogStatusFn,
  deleteMinorLogFn,
  initMinorVideoMediaFn,
  uploadMinorMediaChunkFn,
  deleteMinorMediaFn,
  getMinorLogFilterOptionsFn,
} from '../server/minor-log'
import type {
  MinorLogFormPayload,
  MinorLogSearchParams,
  MinorLogStatus,
  PendingVideoUpload,
} from '../types/minor-log'
import { VIDEO_CHUNK_SIZE_BYTES, blobSliceToBase64 } from './media-utils'

export function useMinorLogStats() {
  return useQuery({
    queryKey: ['minor-log-stats'],
    queryFn: () => getMinorLogStatsFn(),
  })
}

export function useSearchMinorLogs(params: MinorLogSearchParams) {
  return useQuery({
    queryKey: ['minor-logs', params],
    queryFn: () => searchMinorLogsFn({ data: params }),
  })
}

export function useMinorLog(id: string) {
  return useQuery({
    queryKey: ['minor-log', id],
    queryFn: () => getMinorLogByIdFn({ data: id }),
    enabled: Boolean(id),
  })
}

export function useMinorLogFilterOptions() {
  return useQuery({
    queryKey: ['minor-log-filter-options'],
    queryFn: () => getMinorLogFilterOptionsFn(),
  })
}

export function useCreateMinorLog() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: MinorLogFormPayload) => createMinorLogFn({ data }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['minor-logs'] })
      queryClient.invalidateQueries({ queryKey: ['minor-log-stats'] })
      queryClient.invalidateQueries({ queryKey: ['minor-log-filter-options'] })
    },
  })
}

export function useUpdateMinorLog() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: MinorLogFormPayload }) =>
      updateMinorLogFn({ data: { id, data } }),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['minor-logs'] })
      queryClient.invalidateQueries({ queryKey: ['minor-log', variables.id] })
      queryClient.invalidateQueries({ queryKey: ['minor-log-stats'] })
      queryClient.invalidateQueries({ queryKey: ['minor-log-filter-options'] })
    },
  })
}

export function useUpdateMinorLogStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: MinorLogStatus }) =>
      updateMinorLogStatusFn({ data: { id, status } }),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['minor-logs'] })
      queryClient.invalidateQueries({ queryKey: ['minor-log', variables.id] })
      queryClient.invalidateQueries({ queryKey: ['minor-log-stats'] })
    },
  })
}

export function useDeleteMinorLog() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteMinorLogFn({ data: id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['minor-logs'] })
      queryClient.invalidateQueries({ queryKey: ['minor-log-stats'] })
      queryClient.invalidateQueries({ queryKey: ['minor-log-filter-options'] })
    },
  })
}

export interface VideoUploadProgress {
  videoIndex: number
  totalVideos: number
  chunkIndex: number
  totalChunks: number
  percent: number
  fileName: string
}

/**
 * Uploads pending staged video files in safe 1.35MB chunks attached to a Minor Log record.
 * Cleans up partial media rows automatically if a chunk fails.
 */
export async function uploadPendingVideosForMinorLog(
  minorLogId: string,
  videos: PendingVideoUpload[],
  onProgress?: (p: VideoUploadProgress) => void
): Promise<void> {
  if (videos.length === 0) return

  for (let vIdx = 0; vIdx < videos.length; vIdx++) {
    const vid = videos[vIdx]
    const totalChunks = Math.max(1, Math.ceil(vid.file.size / VIDEO_CHUNK_SIZE_BYTES))

    const { id: mediaId } = await initMinorVideoMediaFn({
      data: {
        minorLogId,
        thumbnailUrl: vid.thumbnailUrl,
        caption: vid.caption || null,
        fileName: vid.fileName,
        fileSize: vid.fileSize,
        mimeType: vid.mimeType,
        duration: vid.duration,
        chunkCount: totalChunks,
      },
    })

    try {
      for (let cIdx = 0; cIdx < totalChunks; cIdx++) {
        const start = cIdx * VIDEO_CHUNK_SIZE_BYTES
        const end = Math.min(vid.file.size, start + VIDEO_CHUNK_SIZE_BYTES)
        const slice = vid.file.slice(start, end)
        const base64 = await blobSliceToBase64(slice)

        await uploadMinorMediaChunkFn({
          data: {
            mediaId,
            chunkIndex: cIdx,
            data: base64,
          },
        })

        onProgress?.({
          videoIndex: vIdx + 1,
          totalVideos: videos.length,
          chunkIndex: cIdx + 1,
          totalChunks,
          percent: Math.round(((cIdx + 1) / totalChunks) * 100),
          fileName: vid.fileName,
        })
      }
    } catch (err) {
      // Best-effort cleanup of incomplete video media
      try {
        await deleteMinorMediaFn({ data: mediaId })
      } catch {
        // ignore cleanup error
      }
      throw err
    }
  }
}
