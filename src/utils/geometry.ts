import type { Rect, Size, WallState } from '../types'

export function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) return (lo + hi) / 2
  return Math.min(hi, Math.max(lo, v))
}

/** Clamp a fraction rect into the 0..1 square, enforcing a minimum size. */
export function clampFractionRect(r: Rect, minSize = 0.02): Rect {
  const w = clamp(r.w, minSize, 1)
  const h = clamp(r.h, minSize, 1)
  return {
    x: clamp(r.x, 0, 1 - w),
    y: clamp(r.y, 0, 1 - h),
    w,
    h,
  }
}

/** Inset a rect on all sides by the given fraction of its own width/height. */
export function insetRect(r: Rect, fraction: number): Rect {
  return {
    x: r.x + r.w * fraction,
    y: r.y + r.h * fraction,
    w: r.w * (1 - 2 * fraction),
    h: r.h * (1 - 2 * fraction),
  }
}

/** Rect with x,y at CENTER (as used by placements). */
export interface CenterRect {
  x: number
  y: number
  w: number
  h: number
}

/** Whether two center-based rects overlap when each is inflated by gap/2 on every side. */
export function centerRectsOverlap(a: CenterRect, b: CenterRect, gap = 0): boolean {
  return Math.abs(b.x - a.x) < (a.w + b.w) / 2 + gap && Math.abs(b.y - a.y) < (a.h + b.h) / 2 + gap
}

/** Real-world size in cm of the wall's selected rect (height derived from pixel aspect). */
export function wallRealSizeCm(wall: WallState): Size {
  const pxW = wall.rect.w * wall.imageSize.w
  const pxH = wall.rect.h * wall.imageSize.h
  const w = wall.realWidthCm
  const h = pxW > 0 ? (pxH / pxW) * w : 0
  return { w, h }
}
