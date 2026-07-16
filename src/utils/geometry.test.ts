import { describe, expect, it } from 'vitest'
import { centerRectsOverlap, clamp, clampFractionRect, insetRect, wallRealSizeCm } from './geometry'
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

  it('derives the wall rect real height from pixel aspect', () => {
    const wall: WallState = {
      imageBlobId: 'x',
      imageSize: { w: 4000, h: 3000 },
      rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, // 2000×1500 px
      realWidthCm: 200,
    }
    const size = wallRealSizeCm(wall)
    expect(size.w).toBe(200)
    expect(size.h).toBeCloseTo(150)
  })
})
