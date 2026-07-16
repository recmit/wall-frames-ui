import type { Rect } from '../types'
import { insetRect } from '../utils/geometry'

/** Rects are fractions (0..1) of the analyzed image. */
export interface DetectionResult {
  crop: Rect
  opening: Rect
}

/**
 * Provider-agnostic frame detection. v1 ships a heuristic implementation;
 * AI-backed detectors (Anthropic/OpenAI vision, background-removal services)
 * plug in behind this same interface — see ROADMAP.md.
 */
export interface FrameDetector {
  detect(image: ImageDataLike): Promise<DetectionResult | null>
}

/** Structural subset of ImageData so the core logic is testable without a DOM. */
export interface ImageDataLike {
  width: number
  height: number
  data: Uint8ClampedArray // RGBA
}

/**
 * Finds the bounding box of the non-background content in a product photo.
 * Estimates the background color from the border pixels (Amazon-style images
 * are near-white), then scans rows/columns inward for the first line where
 * enough pixels differ from it. Returns fractions of the image, or null when
 * nothing sensible is found (busy background, no padding).
 */
export function findContentBounds(
  img: ImageDataLike,
  colorThreshold = 40,
  lineFraction = 0.02,
): Rect | null {
  const { width: w, height: h, data } = img
  if (w < 4 || h < 4) return null

  // Estimate background color: average of the 1px border.
  let br = 0
  let bg = 0
  let bb = 0
  let n = 0
  const addPixel = (x: number, y: number) => {
    const i = (y * w + x) * 4
    br += data[i]
    bg += data[i + 1]
    bb += data[i + 2]
    n++
  }
  for (let x = 0; x < w; x++) {
    addPixel(x, 0)
    addPixel(x, h - 1)
  }
  for (let y = 1; y < h - 1; y++) {
    addPixel(0, y)
    addPixel(w - 1, y)
  }
  br /= n
  bg /= n
  bb /= n

  const isContent = (x: number, y: number) => {
    const i = (y * w + x) * 4
    const dr = data[i] - br
    const dg = data[i + 1] - bg
    const db = data[i + 2] - bb
    return Math.sqrt(dr * dr + dg * dg + db * db) > colorThreshold
  }

  const rowHasContent = (y: number) => {
    let count = 0
    const needed = Math.max(2, w * lineFraction)
    for (let x = 0; x < w; x++) {
      if (isContent(x, y) && ++count >= needed) return true
    }
    return false
  }
  const colHasContent = (x: number) => {
    let count = 0
    const needed = Math.max(2, h * lineFraction)
    for (let y = 0; y < h; y++) {
      if (isContent(x, y) && ++count >= needed) return true
    }
    return false
  }

  let top = 0
  while (top < h && !rowHasContent(top)) top++
  if (top === h) return null // blank image
  let bottom = h - 1
  while (bottom > top && !rowHasContent(bottom)) bottom--
  let left = 0
  while (left < w && !colHasContent(left)) left++
  let right = w - 1
  while (right > left && !colHasContent(right)) right--

  const bw = right - left + 1
  const bh = bottom - top + 1
  // No meaningful padding found, or box implausibly small → let the user drag manually.
  if (bw / w > 0.98 && bh / h > 0.98) return null
  if (bw / w < 0.05 || bh / h < 0.05) return null

  return { x: left / w, y: top / h, w: bw / w, h: bh / h }
}

export class HeuristicDetector implements FrameDetector {
  async detect(image: ImageDataLike): Promise<DetectionResult | null> {
    const crop = findContentBounds(image)
    if (!crop) return null
    return { crop, opening: insetRect(crop, 0.125) }
  }
}

export const FULL_IMAGE_CROP: Rect = { x: 0, y: 0, w: 1, h: 1 }

export function defaultDetection(): DetectionResult {
  return { crop: FULL_IMAGE_CROP, opening: insetRect(FULL_IMAGE_CROP, 0.125) }
}

/**
 * Browser helper: downsample a blob onto a canvas and run the heuristic detector.
 * `detected` distinguishes a genuine hit from the full-image fallback, so callers
 * only trust (and warn about) real detections.
 */
export async function detectFromBlob(blob: Blob): Promise<DetectionResult & { detected: boolean }> {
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
    if (!ctx) return { ...defaultDetection(), detected: false }
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()
    const result = await new HeuristicDetector().detect(ctx.getImageData(0, 0, w, h))
    return result ? { ...result, detected: true } : { ...defaultDetection(), detected: false }
  } catch {
    return { ...defaultDetection(), detected: false }
  }
}
