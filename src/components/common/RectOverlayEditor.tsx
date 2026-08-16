import { useRef, useState } from 'react'
import type { Rect, OpeningShape } from '../../types'
import { clamp, clampFractionRect } from '../../utils/geometry'

export interface OverlayRect {
  id: string
  rect: Rect // fractions of the image
  color: string
  label: string
  /**
   * Lock the rect's PIXEL aspect ratio (w/h) while resizing/drawing.
   * Dragging one axis grows/shrinks the other to keep the ratio.
   */
  aspectPx?: number
  /** Render the overlay hinting at this opening shape (border-radius only). */
  shape?: OpeningShape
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

const SHAPE_RADIUS: Record<OpeningShape, string | undefined> = {
  rect: undefined,
  rounded: '8%',
  oval: '50%',
  arch: '50% 50% 0 0',
}

/**
 * An image with draggable/resizable rectangle overlays, all in fraction (0..1)
 * coordinates. Only the active rect is editable; drag on empty image area
 * draws it fresh, drag its body moves it, handles resize it.
 */
export function RectOverlayEditor({ src, rects, activeId, onChange, onActivate, onCommit }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)

  const toFraction = (e: { clientX: number; clientY: number }) => {
    const b = containerRef.current!.getBoundingClientRect()
    return {
      x: clamp((e.clientX - b.left) / b.width, 0, 1),
      y: clamp((e.clientY - b.top) / b.height, 0, 1),
    }
  }

  const active = rects.find((r) => r.id === activeId)
  // Aspect in FRACTION space: wFrac/hFrac for the locked pixel ratio.
  const aspectFrac =
    active?.aspectPx && natural && natural.w > 0 ? (active.aspectPx * natural.h) / natural.w : null

  const startDrag = (e: React.PointerEvent, d: Drag) => {
    e.preventDefault()
    e.stopPropagation()
    containerRef.current?.setPointerCapture(e.pointerId)
    setDrag(d)
  }

  /** Resize with a locked aspect: the dragged axis leads, the other follows. */
  const resizeWithAspect = (o: Rect, dir: ResizeDir, dx: number, dy: number, a: number): Rect => {
    const isCorner = dir.length === 2
    if (isCorner || dir === 'e' || dir === 'w') {
      // Width leads. Anchor: opposite horizontal edge (corners/e/w all anchor there).
      const anchorX = dir.includes('w') ? o.x + o.w : o.x
      let w = dir.includes('w') ? o.w - dx : o.w + dx
      w = clamp(w, MIN_SIZE, dir.includes('w') ? anchorX : 1 - anchorX)
      let h = w / a
      // Vertical anchor: opposite edge for corners, center for e/w.
      const anchorY = isCorner ? (dir.includes('n') ? o.y + o.h : o.y) : o.y + o.h / 2
      const maxH = isCorner
        ? dir.includes('n')
          ? anchorY
          : 1 - anchorY
        : 2 * Math.min(anchorY, 1 - anchorY)
      if (h > maxH) {
        h = Math.max(MIN_SIZE, maxH)
        w = h * a
      }
      const x = dir.includes('w') ? anchorX - w : anchorX
      const y = isCorner ? (dir.includes('n') ? anchorY - h : anchorY) : anchorY - h / 2
      return { x, y, w, h }
    }
    // n/s: height leads, horizontal center anchored.
    const anchorY = dir === 'n' ? o.y + o.h : o.y
    let h = dir === 'n' ? o.h - dy : o.h + dy
    h = clamp(h, MIN_SIZE, dir === 'n' ? anchorY : 1 - anchorY)
    let w = h * a
    const cx = o.x + o.w / 2
    const maxW = 2 * Math.min(cx, 1 - cx)
    if (w > maxW) {
      w = Math.max(MIN_SIZE, maxW)
      h = w / a
    }
    return { x: cx - w / 2, y: dir === 'n' ? anchorY - h : anchorY, w, h }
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
      const dx = p.x - drag.start.x
      const dy = p.y - drag.start.y
      if (aspectFrac) {
        onChange(activeId, resizeWithAspect(drag.orig, drag.dir, dx, dy, aspectFrac))
        return
      }
      const o = drag.orig
      let left = o.x
      let top = o.y
      let right = o.x + o.w
      let bottom = o.y + o.h
      if (drag.dir.includes('w')) left = clamp(o.x + dx, 0, right - MIN_SIZE)
      if (drag.dir.includes('e')) right = clamp(o.x + o.w + dx, left + MIN_SIZE, 1)
      if (drag.dir.includes('n')) top = clamp(o.y + dy, 0, bottom - MIN_SIZE)
      if (drag.dir.includes('s')) bottom = clamp(o.y + o.h + dy, top + MIN_SIZE, 1)
      onChange(activeId, { x: left, y: top, w: right - left, h: bottom - top })
    } else {
      // draw
      if (aspectFrac) {
        // Width leads; grow toward the drag direction from the start point.
        let w = clamp(Math.abs(p.x - drag.start.x), MIN_SIZE, 1)
        let h = w / aspectFrac
        const sx = Math.sign(p.x - drag.start.x) || 1
        const sy = Math.sign(p.y - drag.start.y) || 1
        const maxH = sy > 0 ? 1 - drag.start.y : drag.start.y
        if (h > maxH) {
          h = Math.max(MIN_SIZE, maxH)
          w = h * aspectFrac
        }
        const maxW = sx > 0 ? 1 - drag.start.x : drag.start.x
        if (w > maxW) {
          w = Math.max(MIN_SIZE, maxW)
          h = w / aspectFrac
        }
        onChange(activeId, {
          x: sx > 0 ? drag.start.x : drag.start.x - w,
          y: sy > 0 ? drag.start.y : drag.start.y - h,
          w,
          h,
        })
        return
      }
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
      <img
        src={src}
        alt=""
        draggable={false}
        onLoad={(e) =>
          setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
        }
      />
      {/* Smallest rect last, i.e. on top, regardless of which is active: a nested rect
          (the opening inside the frame edge, the reference object inside the hanging
          area) would otherwise be completely covered by the active outer one and become
          impossible to click — you'd have to shrink the outer rect just to reach it.
          The outer rect stays movable from anywhere the inner one doesn't cover, and its
          resize handles sit on its own border, which the inner rect never overlaps. */}
      {[...rects]
        .sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h)
        .map((r) => {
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
                borderRadius: r.shape ? SHAPE_RADIUS[r.shape] : undefined,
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
