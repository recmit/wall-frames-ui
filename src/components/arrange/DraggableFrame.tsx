import { useRef } from 'react'
import type { FrameSpec, Placement, Size } from '../../types'
import { clamp } from '../../utils/geometry'

interface Props {
  frame: FrameSpec
  placement: Placement
  url: string
  /** Display pixels per real-world cm. */
  scale: number
  wallSizeCm: Size
  onMove: (p: Placement) => void
}

/** A frame composite rendered at true scale inside the hanging area, draggable. */
export function DraggableFrame({ frame, placement, url, scale, wallSizeCm, onMove }: Props) {
  const dragStart = useRef<{ px: number; py: number; orig: Placement } | null>(null)

  const wCm = frame.outerCm.w
  const hCm = frame.outerCm.h

  return (
    <img
      className="wall-frame"
      src={url}
      alt={frame.name}
      title={frame.name}
      draggable={false}
      style={{
        left: (placement.x - wCm / 2) * scale,
        top: (placement.y - hCm / 2) * scale,
        width: wCm * scale,
        height: hCm * scale,
      }}
      onPointerDown={(e) => {
        e.preventDefault()
        ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
        dragStart.current = { px: e.clientX, py: e.clientY, orig: placement }
      }}
      onPointerMove={(e) => {
        const d = dragStart.current
        if (!d) return
        onMove({
          x: clamp(d.orig.x + (e.clientX - d.px) / scale, wCm / 2, wallSizeCm.w - wCm / 2),
          y: clamp(d.orig.y + (e.clientY - d.py) / scale, hCm / 2, wallSizeCm.h - hCm / 2),
        })
      }}
      onPointerUp={() => (dragStart.current = null)}
      onPointerCancel={() => (dragStart.current = null)}
    />
  )
}
