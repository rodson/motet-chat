'use client'

import { Button, type ComposerModes } from 'motet-ui'
import { Brain, Globe } from 'lucide-react'

export interface ModeChipsProps {
  modes: ComposerModes
  onModesChange: (next: ComposerModes) => void
  webAllowed: boolean
}

/** Host-owned mode chips: the composer's `toolbar` slot renders these. */
export function ModeChips({ modes, onModesChange, webAllowed }: ModeChipsProps) {
  const toggle = (key: keyof ComposerModes) => onModesChange({ ...modes, [key]: !modes[key] })

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        size="sm"
        pill
        variant={modes.think ? 'primary' : 'outline'}
        aria-pressed={modes.think}
        leftIcon={<Brain className="h-3.5 w-3.5" aria-hidden="true" />}
        onClick={() => toggle('think')}
      >
        Think
      </Button>
      <Button
        size="sm"
        pill
        variant={modes.web ? 'primary' : 'outline'}
        aria-pressed={modes.web}
        disabled={!webAllowed}
        leftIcon={<Globe className="h-3.5 w-3.5" aria-hidden="true" />}
        onClick={() => toggle('web')}
      >
        Search
      </Button>
    </div>
  )
}
