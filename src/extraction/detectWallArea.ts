import type { Rect } from '../types'
import { insetRect } from '../utils/geometry'
import type { ImageDataLike } from './detect'

/** Fallback hanging area when nothing convincing is found in the photo. */
export const DEFAULT_WALL_RECT: Rect = { x: 0.15, y: 0.15, w: 0.7, h: 0.55 }

/** How far a pixel may sit from the wall color and still count as wall. */
const WALL_COLOR_THRESHOLD = 38
/** Reject suggestions smaller than this fraction of the photo — too flimsy to trust. */
const MIN_AREA_FRACTION = 0.12
/** Keep the suggestion off the very edge of the found wall region. */
const EDGE_INSET = 0.06

/**
 * Estimates the wall's own color from the upper band of the photo, where wall
 * pixels dominate (ceilings aside, furniture and floors live lower down). Uses a
 * coarse RGB histogram and returns the modal bucket's mean, which survives
 * shadows and texture far better than an average would.
 */
export function estimateWallColor(
  img: ImageDataLike,
  bandFraction = 0.5,
): { r: number; g: number; b: number } | null {
  const { width: w, height: h, data } = img
  if (w < 2 || h < 2) return null
  const rows = Math.max(1, Math.round(h * bandFraction))
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>()
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      // 32-level buckets: fine enough to separate wall from furniture, coarse
      // enough that lighting gradients across one wall stay in one bucket.
      const key = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5)
      const acc = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 }
      acc.r += r
      acc.g += g
      acc.b += b
      acc.n++
      buckets.set(key, acc)
    }
  }
  let best: { r: number; g: number; b: number; n: number } | null = null
  for (const acc of buckets.values()) if (!best || acc.n > best.n) best = acc
  if (!best) return null
  return { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n }
}

/**
 * Largest all-true axis-aligned rectangle in a boolean mask, as [x, y, w, h] in
 * cells. Standard largest-rectangle-in-histogram sweep: one monotonic stack pass
 * per row over the running column heights, so O(width × height).
 */
export function largestTrueRect(
  mask: boolean[],
  w: number,
  h: number,
): { x: number; y: number; w: number; h: number } | null {
  const heights = new Array<number>(w).fill(0)
  let best: { x: number; y: number; w: number; h: number } | null = null
  let bestArea = 0

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) heights[x] = mask[y * w + x] ? heights[x] + 1 : 0

    const stack: number[] = [] // indices of bars in increasing height
    for (let x = 0; x <= w; x++) {
      const cur = x === w ? 0 : heights[x]
      while (stack.length > 0 && heights[stack[stack.length - 1]] >= cur) {
        const top = stack.pop()!
        const height = heights[top]
        const left = stack.length > 0 ? stack[stack.length - 1] + 1 : 0
        const width = x - left
        const area = width * height
        if (height > 0 && area > bestArea) {
          bestArea = area
          best = { x: left, y: y - height + 1, w: width, h: height }
        }
      }
      stack.push(x)
    }
  }
  return best
}

/**
 * Suggests a hanging area: the largest rectangle of uniform wall color in the
 * photo, inset a little. Best-effort only — it is a starting point the user drags,
 * and it returns null (caller keeps the default) on busy or patterned walls where
 * nothing convincing is found. Rects are fractions (0..1) of the image.
 */
export function detectWallArea(img: ImageDataLike): Rect | null {
  const { width: w, height: h, data } = img
  if (w < 8 || h < 8) return null
  const wall = estimateWallColor(img)
  if (!wall) return null

  const mask = new Array<boolean>(w * h)
  let wallPixels = 0
  for (let i = 0, p = 0; p < w * h; p++, i += 4) {
    const dr = data[i] - wall.r
    const dg = data[i + 1] - wall.g
    const db = data[i + 2] - wall.b
    const isWall = Math.sqrt(dr * dr + dg * dg + db * db) <= WALL_COLOR_THRESHOLD
    mask[p] = isWall
    if (isWall) wallPixels++
  }
  // Nothing wall-like, or the whole photo is one flat color (a close-up, or a
  // blank test image) — no information either way, so don't pretend.
  if (wallPixels / (w * h) < MIN_AREA_FRACTION || wallPixels / (w * h) > 0.98) return null

  const box = largestTrueRect(mask, w, h)
  if (!box) return null
  if ((box.w * box.h) / (w * h) < MIN_AREA_FRACTION) return null

  return insetRect({ x: box.x / w, y: box.y / h, w: box.w / w, h: box.h / h }, EDGE_INSET)
}

/**
 * Browser helper: downsample a wall photo and run {@link detectWallArea}.
 * Mirrors `detectFromBlob` in `detect.ts`; `detected` tells callers whether the
 * rect is a real suggestion or just the default.
 */
export async function detectWallAreaFromBlob(
  blob: Blob,
): Promise<{ rect: Rect; detected: boolean }> {
  try {
    const bitmap = await createImageBitmap(blob)
    const maxDim = 256
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return { rect: DEFAULT_WALL_RECT, detected: false }
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()
    const rect = detectWallArea(ctx.getImageData(0, 0, w, h))
    return rect ? { rect, detected: true } : { rect: DEFAULT_WALL_RECT, detected: false }
  } catch {
    return { rect: DEFAULT_WALL_RECT, detected: false }
  }
}
