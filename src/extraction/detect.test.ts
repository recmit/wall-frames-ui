import { describe, expect, it } from 'vitest'
import { findContentBounds, HeuristicDetector, type ImageDataLike } from './detect'

/** Synthetic product photo: white background with a dark rectangle. */
function syntheticImage(
  w: number,
  h: number,
  box: { x: number; y: number; w: number; h: number } | null,
  bg = [255, 255, 255],
  fg = [60, 40, 30],
): ImageDataLike {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inside = box && x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h
      const [r, g, b] = inside ? fg : bg
      const i = (y * w + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = 255
    }
  }
  return { width: w, height: h, data }
}

describe('findContentBounds', () => {
  it('finds a dark frame on a white background', () => {
    const img = syntheticImage(200, 160, { x: 40, y: 20, w: 100, h: 120 })
    const bounds = findContentBounds(img)
    expect(bounds).not.toBeNull()
    expect(bounds!.x).toBeCloseTo(40 / 200, 1)
    expect(bounds!.y).toBeCloseTo(20 / 160, 1)
    expect(bounds!.w).toBeCloseTo(100 / 200, 1)
    expect(bounds!.h).toBeCloseTo(120 / 160, 1)
  })

  it('works with a non-white background too', () => {
    const img = syntheticImage(100, 100, { x: 30, y: 30, w: 40, h: 40 }, [240, 235, 228])
    const bounds = findContentBounds(img)
    expect(bounds).not.toBeNull()
    expect(bounds!.x).toBeCloseTo(0.3, 1)
  })

  it('returns null for a blank image', () => {
    expect(findContentBounds(syntheticImage(100, 100, null))).toBeNull()
  })

  it('returns null when content fills the whole image (no padding to crop)', () => {
    const img = syntheticImage(100, 100, { x: 0, y: 0, w: 100, h: 100 })
    expect(findContentBounds(img)).toBeNull()
  })
})

describe('HeuristicDetector', () => {
  it('suggests an opening inset within the crop', async () => {
    const img = syntheticImage(200, 200, { x: 50, y: 50, w: 100, h: 100 })
    const result = await new HeuristicDetector().detect(img)
    expect(result).not.toBeNull()
    const { crop, opening } = result!
    expect(opening.x).toBeGreaterThan(crop.x)
    expect(opening.y).toBeGreaterThan(crop.y)
    expect(opening.x + opening.w).toBeLessThan(crop.x + crop.w)
    expect(opening.y + opening.h).toBeLessThan(crop.y + crop.h)
  })
})
