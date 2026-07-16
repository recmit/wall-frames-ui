import { useRef, useState } from 'react'
import type { Rect } from '../../types'
import { clamp, clampFractionRect } from '../../utils/geometry'

export interface OverlayRect {
  id: string
  rect: Rect // fractions of the image
  color: string
  label: string
}

interface Props {
  src: string
  rects: OverlayRect[]
  activeId: string
  onChange: (id: string, rect: Rect) => void
  onActivate?: (id: string) => void
  /** Called when a drag interaction finishes (useful to trigger expensive work once). */
  onCommit?: () => void
}

type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
const HANDLES: ResizeDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

type Drag =
  | { kind: 'move'; start: { x: number; y: number }; orig: Rect }
  | { kind: 'resize'; dir: ResizeDir; start: { x: number; y: number }; orig: Rect }
  | { kind: 'draw'; start: { x: number; y: number } }

const MIN_SIZE = 0.02

/**
 * An image with draggable/resizable rectangle overlays, all in fraction (0..1)
 * coordinates. Only the active rect is editable; drag on empty image area
 * draws it fresh, drag its body moves it, handles resize it.
 */
export function RectOverlayEditor({ src, rects, activeId, onChange, onActivate, onCommit }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)

  const toFraction = (e: { clientX: number; clientY: number }) => {
    const b = containerRef.current!.getBoundingClientRect()
    return {
      x: clamp((e.clientX - b.left) / b.width, 0, 1),
      y: clamp((e.clientY - b.top) / b.height, 0, 1),
    }
  }

  const active = rects.find((r) => r.id === activeId)

  const startDrag = (e: React.PointerEvent, d: Drag) => {
    e.preventDefault()
    e.stopPropagation()
    containerRef.current?.setPointerCapture(e.pointerId)
    setDrag(d)
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!drag || !active) return
    const p = toFraction(e)

    if (drag.kind === 'move') {
      const dx = p.x - drag.start.x
      const dy = p.y - drag.start.y
      onChange(activeId, {
        x: clamp(drag.orig.x + dx, 0, 1 - drag.orig.w),
        y: clamp(drag.orig.y + dy, 0, 1 - drag.orig.h),
        w: drag.orig.w,
        h: drag.orig.h,
      })
    } else if (drag.kind === 'resize') {
      const o = drag.orig
      let left = o.x
      let top = o.y
      let right = o.x + o.w
      let bottom = o.y + o.h
      const dx = p.x - drag.start.x
      const dy = p.y - drag.start.y
      if (drag.dir.includes('w')) left = clamp(o.x + dx, 0, right - MIN_SIZE)
      if (drag.dir.includes('e')) right = clamp(o.x + o.w + dx, left + MIN_SIZE, 1)
      if (drag.dir.includes('n')) top = clamp(o.y + dy, 0, bottom - MIN_SIZE)
      if (drag.dir.includes('s')) bottom = clamp(o.y + o.h + dy, top + MIN_SIZE, 1)
      onChange(activeId, { x: left, y: top, w: right - left, h: bottom - top })
    } else {
      // draw
      const x = Math.min(drag.start.x, p.x)
      const y = Math.min(drag.start.y, p.y)
      onChange(
        activeId,
        clampFractionRect({
          x,
          y,
          w: Math.abs(p.x - drag.start.x),
          h: Math.abs(p.y - drag.start.y),
        }),
      )
    }
  }

  const endDrag = (e: React.PointerEvent) => {
    if (!drag) return
    containerRef.current?.releasePointerCapture(e.pointerId)
    setDrag(null)
    onCommit?.()
  }

  return (
    <div
      ref={containerRef}
      className="rect-editor"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === 'IMG') {
          startDrag(e, { kind: 'draw', start: toFraction(e) })
        }
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <img src={src} alt="" draggable={false} />
      {rects.map((r) => {
        const isActive = r.id === activeId
        return (
          <div
            key={r.id}
            className={`overlay-rect ${isActive ? 'active' : ''}`}
            style={{
              left: `${r.rect.x * 100}%`,
              top: `${r.rect.y * 100}%`,
              width: `${r.rect.w * 100}%`,
              height: `${r.rect.h * 100}%`,
              // Custom property drives border/handle/label colors in CSS.
              ['--rect-color' as string]: r.color,
            }}
            onPointerDown={(e) => {
              if (isActive) {
                startDrag(e, { kind: 'move', start: toFraction(e), orig: r.rect })
              } else {
                e.stopPropagation()
                onActivate?.(r.id)
              }
            }}
          >
            <span className="overlay-label">{r.label}</span>
            {isActive &&
              HANDLES.map((dir) => (
                <span
                  key={dir}
                  className={`overlay-handle handle-${dir}`}
                  onPointerDown={(e) =>
                    startDrag(e, { kind: 'resize', dir, start: toFraction(e), orig: r.rect })
                  }
                />
              ))}
          </div>
        )
      })}
    </div>
  )
}
