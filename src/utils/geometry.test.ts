import { describe, expect, it } from 'vitest'
import {
  centerRectsOverlap,
  clamp,
  clampFractionRect,
  cropTargetAspect,
  insetRect,
  rectPixelAspect,
  referenceAccuracy,
  reshapeRectToAspect,
  turnRotation,
  wallRealSizeCm,
} from './geometry'
import type { WallState } from '../types'

describe('geometry', () => {
  it('clamp handles inverted ranges by returning the midpoint', () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-1, 0, 10)).toBe(0)
    expect(clamp(11, 0, 10)).toBe(10)
    expect(clamp(3, 10, 0)).toBe(5) // frame wider than wall → centered
  })

  it('clampFractionRect keeps rects inside the unit square', () => {
    const r = clampFractionRect({ x: 0.9, y: -0.2, w: 0.5, h: 0.01 })
    expect(r.x + r.w).toBeLessThanOrEqual(1)
    expect(r.y).toBeGreaterThanOrEqual(0)
    expect(r.h).toBeGreaterThanOrEqual(0.02)
  })

  it('insetRect shrinks symmetrically', () => {
    const r = insetRect({ x: 0, y: 0, w: 1, h: 1 }, 0.125)
    expect(r).toEqual({ x: 0.125, y: 0.125, w: 0.75, h: 0.75 })
  })

  it('centerRectsOverlap detects overlap including gap inflation', () => {
    const a = { x: 0, y: 0, w: 10, h: 10 }
    expect(centerRectsOverlap(a, { x: 9, y: 0, w: 10, h: 10 })).toBe(true)
    expect(centerRectsOverlap(a, { x: 11, y: 0, w: 10, h: 10 })).toBe(false)
    expect(centerRectsOverlap(a, { x: 12, y: 0, w: 10, h: 10 }, 5)).toBe(true)
  })

  it('reshapeRectToAspect hits the target pixel aspect, preserving center and area', () => {
    const img = { w: 1000, h: 1300 }
    const rect = { x: 0.15, y: 0.1, w: 0.7, h: 0.85 } // 700×1105 px, aspect ≈ 0.633
    const target = 50 / 70
    const out = reshapeRectToAspect(rect, target, img)
    expect(rectPixelAspect(out, img)).toBeCloseTo(target, 6)
    // center preserved
    expect(out.x + out.w / 2).toBeCloseTo(rect.x + rect.w / 2, 6)
    expect(out.y + out.h / 2).toBeCloseTo(rect.y + rect.h / 2, 6)
    // pixel area preserved
    const area = (r: typeof rect) => r.w * img.w * (r.h * img.h)
    expect(area(out)).toBeCloseTo(area(rect), 0)
  })

  it('reshapeRectToAspect chains losslessly while unclamped', () => {
    const img = { w: 1000, h: 1000 }
    let rect = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }
    const originalArea = rect.w * rect.h
    rect = reshapeRectToAspect(rect, 3 / 4, img)
    rect = reshapeRectToAspect(rect, 4 / 3, img)
    rect = reshapeRectToAspect(rect, 1, img)
    expect(rectPixelAspect(rect, img)).toBeCloseTo(1, 6)
    expect(rect.w * rect.h).toBeCloseTo(originalArea, 6)
  })

  it('reshapeRectToAspect scales down when the target cannot fit the image', () => {
    const img = { w: 1000, h: 1000 }
    const rect = { x: 0.05, y: 0.05, w: 0.9, h: 0.9 }
    const out = reshapeRectToAspect(rect, 5, img) // extremely wide
    expect(out.w).toBeLessThanOrEqual(1)
    expect(out.h).toBeLessThanOrEqual(1)
    expect(out.x).toBeGreaterThanOrEqual(0)
    expect(rectPixelAspect(out, img)).toBeCloseTo(5, 1)
  })

  it('derives the wall rect real height from pixel aspect', () => {
    const wall: WallState = {
      imageBlobId: 'x',
      imageSize: { w: 4000, h: 3000 },
      rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, // 2000×1500 px
      realWidthCm: 200,
      scaleMode: 'measured',
      reference: null,
    }
    const size = wallRealSizeCm(wall)
    expect(size.w).toBeCloseTo(200)
    expect(size.h).toBeCloseTo(150)
  })

  it('derives scale from a reference object of known size', () => {
    const wall: WallState = {
      imageBlobId: 'x',
      imageSize: { w: 4000, h: 3000 },
      rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, // 2000×1500 px
      realWidthCm: 999, // must be ignored in reference mode
      scaleMode: 'reference',
      // A4 landscape, 29.7 cm spanning 10% of a 4000 px image → 400 px
      // → 0.07425 cm/px → area = 2000 px → 148.5 cm wide.
      reference: {
        presetId: 'a4',
        widthCm: 29.7,
        heightCm: 21,
        rect: { x: 0.4, y: 0.4, w: 0.1, h: 0.0705 },
      },
    }
    const size = wallRealSizeCm(wall)
    expect(size.w).toBeCloseTo(148.5)
    expect(size.h).toBeCloseTo(111.375)
  })

  it('falls back to measured width when reference mode has no object', () => {
    const wall: WallState = {
      imageBlobId: 'x',
      imageSize: { w: 4000, h: 3000 },
      rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 },
      realWidthCm: 200,
      scaleMode: 'reference',
      reference: null,
    }
    expect(wallRealSizeCm(wall).w).toBeCloseTo(200)
  })

  it('estimates reference accuracy honestly (coin-sized objects flagged)', () => {
    const base: WallState = {
      imageBlobId: 'x',
      imageSize: { w: 4000, h: 3000 },
      rect: { x: 0, y: 0, w: 0.625, h: 0.5 }, // 2500 px wide area
      realWidthCm: 0,
      scaleMode: 'reference',
      reference: null,
    }
    // A4 spanning 400 px: 3/400 = 0.75% error.
    const a4 = referenceAccuracy({
      ...base,
      reference: {
        presetId: 'a4',
        widthCm: 29.7,
        heightCm: 21,
        rect: { x: 0, y: 0, w: 0.1, h: 0.07 },
      },
    })
    expect(a4).not.toBeNull()
    expect(a4!.scaleError).toBeCloseTo(3 / 400)
    // Coin-sized: 2.4 cm spanning 40 px → 7.5% error — over any sane threshold.
    const coin = referenceAccuracy({
      ...base,
      reference: {
        presetId: 'custom',
        widthCm: 2.4,
        heightCm: 2.4,
        rect: { x: 0, y: 0, w: 0.01, h: 0.01 },
      },
    })
    expect(coin!.scaleError).toBeGreaterThan(0.05)
  })
})

describe('rotation helpers', () => {
  it('cycles quarter turns and wraps at 360', () => {
    expect(turnRotation(0)).toBe(90)
    expect(turnRotation(270)).toBe(0)
    expect(turnRotation(90, 2)).toBe(270)
  })

  it('flips the crop aspect on quarter turns only', () => {
    const size = { w: 30, h: 40 }
    expect(cropTargetAspect(size, 0)).toBeCloseTo(0.75)
    expect(cropTargetAspect(size, 180)).toBeCloseTo(0.75)
    expect(cropTargetAspect(size, 90)).toBeCloseTo(40 / 30)
    expect(cropTargetAspect(size, 270)).toBeCloseTo(40 / 30)
  })

  it('leaves the crop invariant intact when a frame is rotated', () => {
    // Rotating swaps outerCm AND the rotation, so the required crop aspect is unchanged.
    const before = cropTargetAspect({ w: 30, h: 40 }, 0)
    const after = cropTargetAspect({ w: 40, h: 30 }, 90)
    expect(after).toBeCloseTo(before)
  })
})
