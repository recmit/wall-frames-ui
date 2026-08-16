import type { Rect, Rotation, Size, WallState } from '../types'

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

/** Aspect ratio (w/h) of a fraction rect measured in image PIXELS. */
export function rectPixelAspect(rect: Rect, img: Size): number {
  const h = rect.h * img.h
  return h > 0 ? (rect.w * img.w) / h : 0
}

/**
 * The aspect (w/h) the crop must have IN THE PRODUCT IMAGE for a frame of size
 * `outerCm` hung at `rotation`. A quarter turn swaps the axes: a 30×40 frame hung
 * sideways is 40×30 on the wall but still a 30:40 region of the photo.
 */
export function cropTargetAspect(outerCm: Size, rotation: Rotation = 0): number {
  return rotation % 180 === 0 ? outerCm.w / outerCm.h : outerCm.h / outerCm.w
}

/** Add a quarter turn (clockwise), staying inside 0/90/180/270. */
export function turnRotation(rotation: Rotation, quarters = 1): Rotation {
  return (((rotation / 90 + quarters) % 4) * 90) as Rotation
}

/**
 * Reshape a fraction rect so its PIXEL aspect matches `targetPxAspect`, keeping
 * its center and (as far as bounds allow) its pixel area. Grows one axis and
 * shrinks the other, so repeated reshaping never collapses the rect; if the
 * result would poke outside the image it is scaled down uniformly, then clamped.
 */
export function reshapeRectToAspect(rect: Rect, targetPxAspect: number, img: Size): Rect {
  if (!Number.isFinite(targetPxAspect) || targetPxAspect <= 0 || img.w <= 0 || img.h <= 0) {
    return rect
  }
  const wPx = rect.w * img.w
  const hPx = rect.h * img.h
  if (wPx <= 0 || hPx <= 0) return rect

  const areaPx = wPx * hPx
  let newWPx = Math.sqrt(areaPx * targetPxAspect)
  let newHPx = newWPx / targetPxAspect
  // Scale down uniformly if the reshaped rect can't fit in the image at all.
  const scale = Math.min(1, img.w / newWPx, img.h / newHPx)
  newWPx *= scale
  newHPx *= scale

  const w = newWPx / img.w
  const h = newHPx / img.h
  return clampFractionRect(
    { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h },
    0.005,
  )
}

/**
 * The photo's scale in cm per pixel. In `reference` mode it comes from the
 * known-size object marked in the photo; otherwise (or when no reference is
 * set) from the user-measured width of the hanging area.
 */
export function wallCmPerPx(wall: WallState): number {
  if (wall.scaleMode === 'reference' && wall.reference) {
    const refPxW = wall.reference.rect.w * wall.imageSize.w
    if (refPxW > 0) return wall.reference.widthCm / refPxW
  }
  const pxW = wall.rect.w * wall.imageSize.w
  return pxW > 0 ? wall.realWidthCm / pxW : 0
}

/** Real-world size in cm of the wall's selected rect (height derived from pixel aspect). */
export function wallRealSizeCm(wall: WallState): Size {
  const cmPerPx = wallCmPerPx(wall)
  return {
    w: wall.rect.w * wall.imageSize.w * cmPerPx,
    h: wall.rect.h * wall.imageSize.h * cmPerPx,
  }
}

/** Assumed pixel error when a human drags a box around the reference object. */
export const REF_MARKING_ERROR_PX = 3

export interface ReferenceAccuracy {
  /** Width of the marked object in image pixels. */
  refPxW: number
  /** Relative scale error, e.g. 0.02 = 2%. */
  scaleError: number
  /** That error expressed in cm across the hanging area's width. */
  areaErrorCm: number
}

/** Honest accuracy estimate for reference-object calibration (null when N/A). */
export function referenceAccuracy(wall: WallState): ReferenceAccuracy | null {
  if (wall.scaleMode !== 'reference' || !wall.reference) return null
  const refPxW = wall.reference.rect.w * wall.imageSize.w
  if (refPxW <= 0) return null
  const scaleError = REF_MARKING_ERROR_PX / refPxW
  return { refPxW, scaleError, areaErrorCm: wallRealSizeCm(wall).w * scaleError }
}
