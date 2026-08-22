import { describe, expect, it } from 'vitest'
import type { ImageDataLike } from './detect'
import { detectWallArea, estimateWallColor, largestTrueRect } from './detectWallArea'

/** Build an ImageDataLike by asking a callback for each pixel's RGB. */
function image(w: number, h: number, rgb: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = rgb(x, y)
      const i = (y * w + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = 255
    }
  }
  return { width: w, height: h, data } as ImageDataLike
}

const mask = (w: number, h: number, on: (x: number, y: number) => boolean) =>
  Array.from({ length: w * h }, (_, i) => on(i % w, Math.floor(i / w)))

describe('largestTrueRect', () => {
  it('finds a solid block', () => {
    const box = largestTrueRect(
      mask(10, 10, (x, y) => x >= 2 && x < 8 && y >= 3 && y < 9),
      10,
      10,
    )
    expect(box).toEqual({ x: 2, y: 3, w: 6, h: 6 })
  })

  it('prefers the larger of two blocks', () => {
    const box = largestTrueRect(
      mask(12, 6, (x, y) => (x < 3 && y < 3) || (x >= 6 && x < 11 && y >= 1 && y < 5)),
      12,
      6,
    )
    expect(box).toEqual({ x: 6, y: 1, w: 5, h: 4 })
  })

  it('returns null for an empty mask', () => {
    expect(
      largestTrueRect(
        mask(5, 5, () => false),
        5,
        5,
      ),
    ).toBeNull()
  })
})

describe('estimateWallColor', () => {
  it('picks the dominant colour, not the average', () => {
    // 3/4 pale wall, 1/4 dark stripe: an average would land between them.
    const img = image(20, 20, (x) => (x < 15 ? [230, 228, 220] : [20, 20, 20]))
    const c = estimateWallColor(img)!
    expect(c.r).toBeGreaterThan(200)
    expect(c.g).toBeGreaterThan(200)
  })
})

describe('detectWallArea', () => {
  it('finds the wall above a dark floor and beside dark furniture', () => {
    const img = image(60, 60, (x, y) => {
      if (y >= 45) return [30, 30, 35] // floor
      if (x >= 50) return [40, 35, 30] // cupboard on the right
      return [232, 230, 224] // wall
    })
    const rect = detectWallArea(img)!
    expect(rect).not.toBeNull()
    // Inside the wall region, and a decent chunk of it.
    expect(rect.x + rect.w).toBeLessThanOrEqual(50 / 60)
    expect(rect.y + rect.h).toBeLessThanOrEqual(45 / 60)
    expect(rect.w * rect.h).toBeGreaterThan(0.3)
  })

  it('returns null on a uniform image (nothing to distinguish)', () => {
    expect(detectWallArea(image(40, 40, () => [200, 200, 200]))).toBeNull()
  })

  it('returns null on noise, rather than guessing', () => {
    let seed = 7
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % 256
    }
    expect(detectWallArea(image(40, 40, () => [rand(), rand(), rand()]))).toBeNull()
  })
})
