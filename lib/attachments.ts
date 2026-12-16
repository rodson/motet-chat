import type { FileUIPart } from 'ai'

export const ACCEPT =
  'text/*,.txt,.md,.csv,.json,.log,.xml,.yaml,.yml,application/pdf,image/*,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,.docx,.xlsx,.pptx,.doc,.xls,.ppt'

export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_FILES = 5

export interface PendingAttachment {
  id: string
  name: string
  size: number
  mediaType: string
  part: FileUIPart
}

export function readAttachment(file: File): Promise<PendingAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`))
    reader.onabort = () => reject(new Error(`Failed to read ${file.name}`))
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`Failed to read ${file.name}`))
        return
      }
      const mediaType = file.type || 'application/octet-stream'
      resolve({
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        mediaType,
        part: {
          type: 'file',
          mediaType,
          filename: file.name,
          url: reader.result,
        },
      })
    }
    reader.readAsDataURL(file)
  })
}

export async function addAttachments(
  current: PendingAttachment[],
  files: File[],
): Promise<{ attachments: PendingAttachment[]; error: string | null }> {
  if (files.some((file) => file.size > MAX_FILE_BYTES)) {
    return { attachments: current, error: 'Each file must be 10 MB or smaller.' }
  }
  if (current.length + files.length > MAX_FILES) {
    return { attachments: current, error: 'You can attach up to 5 files.' }
  }
  const added = await Promise.all(files.map(readAttachment))
  return { attachments: [...current, ...added], error: null }
}
