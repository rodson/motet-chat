import type { SVGAttributes } from 'react'

export interface MotetChatMarkProps
  extends Omit<SVGAttributes<SVGSVGElement>, 'width' | 'height' | 'children'> {
  /** Width and height in px. Defaults to 24. */
  size?: number
  /** Accessible name. Without one the mark is decorative (`aria-hidden`). */
  title?: string
}

/** Same geometry as `app/icon.svg`: a speech bubble carrying motet-ui's folded-ribbon M. */
const BUBBLE = 'M8 3h16a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6h-11l-6 5v-5H8a6 6 0 0 1-6-6V9a6 6 0 0 1 6-6Z'
const PANELS = [
  { d: 'M4 27V9.2L10 5V27Z' },
  { d: 'M10 5L16 13.5V23L10 14.5Z', fillOpacity: 0.4 },
  { d: 'M16 13.5L22 5V14.5L16 23Z', fillOpacity: 0.7 },
  { d: 'M22 5L28 9.2V27H22Z' },
]

/** Motet Chat's mark. Monochrome: bubble in `currentColor`, ribbon in the canvas color. */
export function MotetChatMark({ size = 24, title, className, ...props }: MotetChatMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : 'true'}
      {...props}
    >
      {title && <title>{title}</title>}
      <path d={BUBBLE} fill="currentColor" />
      <g transform="translate(8 6) scale(0.5)" fill="var(--mt-bg-canvas)">
        {PANELS.map(({ d, fillOpacity }) => (
          <path key={d} d={d} fillOpacity={fillOpacity} />
        ))}
      </g>
    </svg>
  )
}
