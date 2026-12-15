'use client'

import { Select } from 'motet-ui'
import { isModelEnabled } from '@/lib/chat-session'
import { MODELS } from '@/lib/models'

export interface ModelPickerProps {
  /** `null` means the availability request is still loading. */
  available: string[] | null
  value: string
  onChange: (id: string) => void
}

/** A host-owned model picker: the library's Select over this app's model registry. */
export function ModelPicker({ available, value, onChange }: ModelPickerProps) {
  if (available?.length === 0) {
    return (
      <button
        type="button"
        disabled
        className="h-8 rounded-full border border-[var(--mt-border-default)] px-3 text-xs text-[var(--mt-text-secondary)]"
      >
        未配置模型
      </button>
    )
  }

  return (
    <Select
      className="w-36"
      placeholder="Select model"
      options={MODELS.map(({ id, name }) => ({
        value: id,
        label: name,
        disabled: !isModelEnabled(id, available),
      }))}
      value={value}
      onChange={onChange}
      disabled={available === null}
    />
  )
}
