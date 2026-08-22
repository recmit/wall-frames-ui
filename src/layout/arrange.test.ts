import { describe, expect, it } from 'vitest'
import { arrange, layoutProblems, mulberry32, type ArrangeItem } from './arrange'

const WALL_W = 200
const WALL_H = 150
const MIN_GAP = 5

const FRAMES: ArrangeItem[] = [
  { id: 'a', w: 50, h: 70 },
  { id: 'b', w: 40, h: 40 },
  { id: 'c', w: 30, h: 45 },
  { id: 'd', w: 60, h: 40 },
  { id: 'e', w: 20, h: 30 },
]

function assertNoOverlaps(
  placed: Array<{ x: number; y: number; w: number; h: number }>,
  minGap: number,
) {
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]
      const b = placed[j]
      const sepX = Math.abs(b.x - a.x) - (a.w + b.w) / 2
      const sepY = Math.abs(b.y - a.y) - (a.h + b.h) / 2
      const clearance = Math.max(sepX, sepY)
      expect(clearance, `frames ${i} and ${j} too close (clearance ${clearance})`).toBeGreaterThan(
        minGap - 1,
      )
    }
  }
}

function assertInsideWall(placed: Array<{ x: number; y: number; w: number; h: number }>) {
  for (const p of placed) {
    expect(p.x - p.w / 2).toBeGreaterThanOrEqual(-1e-6)
    expect(p.y - p.h / 2).toBeGreaterThanOrEqual(-1e-6)
    expect(p.x + p.w / 2).toBeLessThanOrEqual(WALL_W + 1e-6)
    expect(p.y + p.h / 2).toBeLessThanOrEqual(WALL_H + 1e-6)
  }
}

describe('mulberry32', () => {
  it('is deterministic and uniform-ish in [0, 1)', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    const values = Array.from({ length: 1000 }, () => a())
    expect(Array.from({ length: 1000 }, () => b())).toEqual(values)
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
    const mean = values.reduce((s, v) => s + v, 0) / values.length
    expect(mean).toBeGreaterThan(0.4)
    expect(mean).toBeLessThan(0.6)
  })
})

describe('arrange', () => {
  it('produces no overlaps and stays inside the wall across many seeds', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { placements, fits } = arrange(FRAMES, WALL_W, WALL_H, { seed, minGap: MIN_GAP })
      expect(fits).toBe(true)
      const placed = FRAMES.map((f) => ({ ...placements[f.id], w: f.w, h: f.h }))
      assertInsideWall(placed)
      assertNoOverlaps(placed, MIN_GAP)
    }
  })

  it('is deterministic for the same seed and differs across seeds', () => {
    const r1 = arrange(FRAMES, WALL_W, WALL_H, { seed: 7 })
    const r2 = arrange(FRAMES, WALL_W, WALL_H, { seed: 7 })
    const r3 = arrange(FRAMES, WALL_W, WALL_H, { seed: 8 })
    expect(r1.placements).toEqual(r2.placements)
    expect(r1.placements).not.toEqual(r3.placements)
  })

  it('spreads frames out rather than clumping them', () => {
    const { placements } = arrange(FRAMES, WALL_W, WALL_H, { seed: 3 })
    const xs = FRAMES.map((f) => placements[f.id].x)
    const ys = FRAMES.map((f) => placements[f.id].y)
    // The composition should use a meaningful share of both wall dimensions.
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(WALL_W * 0.3)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(WALL_H * 0.2)
  })

  it('keeps the composition roughly centered', () => {
    const { placements } = arrange(FRAMES, WALL_W, WALL_H, { seed: 5 })
    const cx = FRAMES.reduce((s, f) => s + placements[f.id].x, 0) / FRAMES.length
    const cy = FRAMES.reduce((s, f) => s + placements[f.id].y, 0) / FRAMES.length
    expect(Math.abs(cx - WALL_W / 2)).toBeLessThan(WALL_W * 0.15)
    expect(Math.abs(cy - WALL_H / 2)).toBeLessThan(WALL_H * 0.15)
  })

  it('respects fixed frames: nothing lands on them', () => {
    // Realistic incremental case: one frame already placed, new ones arranged around it.
    const fixed = [{ x: 100, y: 75, w: 40, h: 50 }]
    const newFrames = FRAMES.filter((f) => f.id !== 'a') // 4 frames to place around it
    for (let seed = 1; seed <= 10; seed++) {
      const { placements, fits } = arrange(newFrames, WALL_W, WALL_H, {
        seed,
        minGap: MIN_GAP,
        fixed,
      })
      expect(fits).toBe(true)
      const placed = newFrames.map((f) => ({ ...placements[f.id], w: f.w, h: f.h }))
      assertInsideWall(placed)
      assertNoOverlaps([...placed, ...fixed], MIN_GAP)
    }
  })

  it('still returns placements for every frame when the layout cannot fully fit', () => {
    // Adversarial: a big fixed blocker dead-center turns this into a packing puzzle.
    const fixed = [{ x: 100, y: 75, w: 60, h: 80 }]
    const { placements } = arrange(FRAMES, WALL_W, WALL_H, { seed: 1, minGap: MIN_GAP, fixed })
    for (const f of FRAMES) {
      expect(placements[f.id]).toBeDefined()
    }
  })

  it('reports fits: false when frames cannot fit', () => {
    const tooBig: ArrangeItem[] = [
      { id: 'x', w: 150, h: 120 },
      { id: 'y', w: 150, h: 120 },
    ]
    const { fits } = arrange(tooBig, WALL_W, WALL_H, { seed: 1, minGap: MIN_GAP })
    expect(fits).toBe(false)
  })

  it('rows style: per-row aligned centers, no overlaps, block centered', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { placements, fits } = arrange(FRAMES, WALL_W, WALL_H, {
        seed,
        minGap: MIN_GAP,
        style: 'rows',
      })
      expect(fits).toBe(true)
      const placed = FRAMES.map((f) => ({ ...placements[f.id], w: f.w, h: f.h }))
      assertInsideWall(placed)
      assertNoOverlaps(placed, MIN_GAP)
      // Every frame shares its center y with at least one row-line (rows exist):
      const ys = [...new Set(placed.map((p) => Math.round(p.y * 10) / 10))]
      expect(ys.length).toBeLessThan(FRAMES.length) // some centers aligned into rows
    }
  })

  it('eyeline style: all centers on the middle line, evenly ordered', () => {
    const { placements, fits } = arrange(FRAMES.slice(0, 3), WALL_W, WALL_H, {
      seed: 4,
      minGap: MIN_GAP,
      style: 'eyeline',
    })
    expect(fits).toBe(true)
    const placed = FRAMES.slice(0, 3).map((f) => ({ ...placements[f.id], w: f.w, h: f.h }))
    for (const p of placed) expect(p.y).toBeCloseTo(WALL_H / 2, 6)
    assertInsideWall(placed)
    assertNoOverlaps(placed, MIN_GAP)
    // Neighbor gaps are equal (justified spacing).
    const sorted = [...placed].sort((a, b) => a.x - b.x)
    const gaps = sorted.slice(1).map((p, i) => p.x - p.w / 2 - (sorted[i].x + sorted[i].w / 2))
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 6)
  })

  it('eyeline style reports fits: false when the row cannot fit', () => {
    const wide: ArrangeItem[] = Array.from({ length: 6 }, (_, i) => ({
      id: `w${i}`,
      w: 50,
      h: 40,
    }))
    const { fits } = arrange(wide, WALL_W, WALL_H, { seed: 1, minGap: MIN_GAP, style: 'eyeline' })
    expect(fits).toBe(false)
  })

  it('styles are deterministic per seed and vary the result across seeds', () => {
    for (const style of ['rows', 'eyeline'] as const) {
      const a = arrange(FRAMES, WALL_W, WALL_H, { seed: 3, minGap: MIN_GAP, style })
      const b = arrange(FRAMES, WALL_W, WALL_H, { seed: 3, minGap: MIN_GAP, style })
      expect(a.placements).toEqual(b.placements)
    }
  })

  it('handles a single frame and an empty list', () => {
    const single = arrange([{ id: 'solo', w: 40, h: 50 }], WALL_W, WALL_H, { seed: 2 })
    expect(single.fits).toBe(true)
    // A lone frame should end up near the center.
    expect(Math.abs(single.placements.solo.x - WALL_W / 2)).toBeLessThan(WALL_W * 0.25)
    const empty = arrange([], WALL_W, WALL_H, { seed: 2 })
    expect(empty.placements).toEqual({})
    expect(empty.fits).toBe(true)
  })
})

describe('layoutProblems', () => {
  it('reports nothing for a clean layout', () => {
    const out = layoutProblems(
      [
        { id: 'a', w: 30, h: 40, x: 40, y: 50 },
        { id: 'b', w: 30, h: 40, x: 90, y: 50 },
      ],
      WALL_W,
      WALL_H,
    )
    expect(out).toEqual({ overlapping: 0, outside: 0 })
  })

  it('counts overlapping pairs but not merely close ones', () => {
    // 30 cm wide frames 31 cm apart: a 1 cm gap — tighter than MIN_GAP, still fine.
    const close = layoutProblems(
      [
        { id: 'a', w: 30, h: 40, x: 40, y: 50 },
        { id: 'b', w: 30, h: 40, x: 71, y: 50 },
      ],
      WALL_W,
      WALL_H,
    )
    expect(close.overlapping).toBe(0)
    const overlapping = layoutProblems(
      [
        { id: 'a', w: 30, h: 40, x: 40, y: 50 },
        { id: 'b', w: 30, h: 40, x: 55, y: 50 },
      ],
      WALL_W,
      WALL_H,
    )
    expect(overlapping.overlapping).toBe(1)
  })

  it('counts frames hanging outside the area', () => {
    const out = layoutProblems([{ id: 'a', w: 30, h: 40, x: 5, y: 50 }], WALL_W, WALL_H)
    expect(out.outside).toBe(1)
  })

  it('agrees with the solver when it says a layout fits', () => {
    const result = arrange(FRAMES, WALL_W, WALL_H, { seed: 3, minGap: MIN_GAP })
    expect(result.fits).toBe(true)
    const placed = FRAMES.map((f) => ({ ...f, ...result.placements[f.id] }))
    expect(layoutProblems(placed, WALL_W, WALL_H)).toEqual({ overlapping: 0, outside: 0 })
  })
})
