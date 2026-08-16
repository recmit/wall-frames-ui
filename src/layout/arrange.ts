import type { Placement } from '../types'
import { clamp, type CenterRect } from '../utils/geometry'

export interface ArrangeItem {
  id: string
  w: number // cm
  h: number // cm
}

export type ArrangeStyle = 'organic' | 'rows' | 'eyeline'

export interface ArrangeOptions {
  seed: number
  /** Minimum clearance between frames, cm. Also used as the wall-edge margin. */
  minGap?: number
  /**
   * Already-placed frames that repel the others but do not move.
   * Only honored by the organic style (structured styles re-lay-out everything).
   */
  fixed?: CenterRect[]
  style?: ArrangeStyle
}

export interface ArrangeResult {
  placements: Record<string, Placement>
  /** False when the frames could not be laid out without overlaps/overflow. */
  fits: boolean
}

/** A frame as actually positioned: `x`/`y` are its CENTER in cm (see `Placement`). */
export interface PlacedItem extends ArrangeItem {
  x: number
  y: number
}

/** What is wrong with a layout as it currently stands. Empty counts ⇒ nothing wrong. */
export interface LayoutProblems {
  /** Pairs of frames whose bounding boxes actually intersect. */
  overlapping: number
  /** Frames sticking out of the hanging area. */
  outside: number
}

/**
 * Inspect real placements rather than trusting the solver's verdict. The solver
 * reports whether IT could find a layout; that answer goes stale the moment the
 * user drags a frame, adds one, or reloads a saved project — so the UI asks this
 * instead. Overlap is tested at zero gap: sitting closer than the preferred
 * spacing is a choice, touching frames is a problem.
 */
export function layoutProblems(
  items: PlacedItem[],
  wallW: number,
  wallH: number,
  tolerance = 0.1,
): LayoutProblems {
  let overlapping = 0
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]
      const b = items[j]
      const dx = Math.abs(b.x - a.x) - (a.w + b.w) / 2
      const dy = Math.abs(b.y - a.y) - (a.h + b.h) / 2
      if (dx < -tolerance && dy < -tolerance) overlapping++
    }
  }
  const outside = items.filter(
    (f) =>
      f.x - f.w / 2 < -tolerance ||
      f.y - f.h / 2 < -tolerance ||
      f.x + f.w / 2 > wallW + tolerance ||
      f.y + f.h / 2 > wallH + tolerance,
  ).length
  return { overlapping, outside }
}

/** Deterministic PRNG — same seed always produces the same arrangement. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled<T>(arr: T[], rand: () => number): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function edgeMargin(minGap: number, wallW: number, wallH: number): number {
  return Math.min(minGap, wallW / 20, wallH / 20)
}

/**
 * Lay out frames inside the wall area. Three styles:
 *  - `organic`: seeded force layout — spread, then compact into an evenly-gapped,
 *    centered cluster with nearly-aligned frames snapped to shared center lines.
 *  - `rows`: gallery rows — frames packed into rows, centers aligned per row,
 *    each row and the whole block centered.
 *  - `eyeline`: one horizontal line — all frame centers on the area's vertical
 *    middle, spaced evenly across the width.
 * Pure and deterministic per (items, wall, options). The seed picks the variant:
 * organic randomizes positions, rows/eyeline randomize the frame order.
 */
export function arrange(
  items: ArrangeItem[],
  wallW: number,
  wallH: number,
  opts: ArrangeOptions,
): ArrangeResult {
  if (items.length === 0) return { placements: {}, fits: true }
  switch (opts.style ?? 'organic') {
    case 'rows':
      return arrangeRows(items, wallW, wallH, opts)
    case 'eyeline':
      return arrangeEyeline(items, wallW, wallH, opts)
    default:
      return arrangeOrganic(items, wallW, wallH, opts)
  }
}

/* ---------------------------------- rows ---------------------------------- */

function arrangeRows(
  items: ArrangeItem[],
  wallW: number,
  wallH: number,
  opts: ArrangeOptions,
): ArrangeResult {
  const minGap = opts.minGap ?? 5
  const margin = edgeMargin(minGap, wallW, wallH)
  const usableW = wallW - 2 * margin
  const order = shuffled(items, mulberry32(opts.seed))

  const rows: ArrangeItem[][] = []
  let current: ArrangeItem[] = []
  let width = 0
  for (const it of order) {
    const needed = it.w + (current.length ? minGap : 0)
    if (current.length && width + needed > usableW) {
      rows.push(current)
      current = []
      width = it.w
    } else {
      width += needed
    }
    current.push(it)
  }
  if (current.length) rows.push(current)

  const rowHeights = rows.map((r) => Math.max(...r.map((i) => i.h)))
  const totalH = rowHeights.reduce((a, b) => a + b, 0) + minGap * (rows.length - 1)
  const fits = totalH <= wallH - 2 * margin && order.every((i) => i.w <= usableW)

  const placements: Record<string, Placement> = {}
  let y = (wallH - totalH) / 2
  rows.forEach((row, ri) => {
    const rowW = row.reduce((a, i) => a + i.w, 0) + minGap * (row.length - 1)
    let x = (wallW - rowW) / 2
    const cy = y + rowHeights[ri] / 2
    for (const it of row) {
      placements[it.id] = {
        x: clamp(x + it.w / 2, it.w / 2, wallW - it.w / 2),
        y: clamp(cy, it.h / 2, wallH - it.h / 2),
      }
      x += it.w + minGap
    }
    y += rowHeights[ri] + minGap
  })
  return { placements, fits }
}

/* -------------------------------- eyeline --------------------------------- */

function arrangeEyeline(
  items: ArrangeItem[],
  wallW: number,
  wallH: number,
  opts: ArrangeOptions,
): ArrangeResult {
  const minGap = opts.minGap ?? 5
  const margin = edgeMargin(minGap, wallW, wallH)
  const usableW = wallW - 2 * margin
  const order = shuffled(items, mulberry32(opts.seed))

  const sumW = order.reduce((a, i) => a + i.w, 0)
  const n = order.length
  // Justify across the width, but never tighter than minGap nor absurdly sparse.
  const justified = n > 1 ? (usableW - sumW) / (n - 1) : 0
  const gap = clamp(justified, minGap, Math.max(minGap, wallW * 0.15))
  const rowW = sumW + gap * (n - 1)
  const fits = rowW <= usableW + 1e-6 && order.every((i) => i.h <= wallH - 2 * margin)

  const placements: Record<string, Placement> = {}
  let x = (wallW - rowW) / 2
  const cy = wallH / 2
  for (const it of order) {
    placements[it.id] = {
      x: clamp(x + it.w / 2, it.w / 2, wallW - it.w / 2),
      y: clamp(cy, it.h / 2, wallH - it.h / 2),
    }
    x += it.w + gap
  }
  return { placements, fits }
}

/* -------------------------------- organic --------------------------------- */

interface Body extends CenterRect {
  fixed: boolean
}

interface Attempt {
  placements: Record<string, Placement>
  fits: boolean
  /** Total residual penetration+overflow, for picking the least-bad failed attempt. */
  penalty: number
}

/**
 * Force-directed layout in phases: seeded random start → spread (repulsion) →
 * compaction (pull toward the group centroid while separation holds, closing
 * accidental holes) → center-line alignment snapping → hard overlap resolution.
 * Rarely, a bad initialization deadlocks (frames trapped between neighbors and a
 * wall), so it retries with seeds derived deterministically from the input seed
 * and returns the first attempt that fits.
 */
function arrangeOrganic(
  items: ArrangeItem[],
  wallW: number,
  wallH: number,
  opts: ArrangeOptions,
): ArrangeResult {
  const ATTEMPTS = 8
  let best: Attempt | null = null
  for (let k = 0; k < ATTEMPTS; k++) {
    // k=0 uses the seed as-is; retries derive new seeds deterministically.
    const seedK = (opts.seed + Math.imul(k, 0x9e3779b9)) >>> 0
    const attempt = attemptArrange(items, wallW, wallH, { ...opts, seed: seedK })
    if (attempt.fits) return { placements: attempt.placements, fits: true }
    if (!best || attempt.penalty < best.penalty) best = attempt
  }
  return { placements: best!.placements, fits: false }
}

function attemptArrange(
  items: ArrangeItem[],
  wallW: number,
  wallH: number,
  opts: ArrangeOptions,
): Attempt {
  const minGap = opts.minGap ?? 5
  const rand = mulberry32(opts.seed)
  const margin = edgeMargin(minGap, wallW, wallH)

  const clampBody = (b: Body) => {
    b.x = clamp(b.x, margin + b.w / 2, wallW - margin - b.w / 2)
    b.y = clamp(b.y, margin + b.h / 2, wallH - margin - b.h / 2)
  }

  const movable: Body[] = items.map((it) => {
    const b: Body = {
      x: margin + it.w / 2 + rand() * Math.max(0, wallW - it.w - 2 * margin),
      y: margin + it.h / 2 + rand() * Math.max(0, wallH - it.h - 2 * margin),
      w: it.w,
      h: it.h,
      fixed: false,
    }
    clampBody(b)
    return b
  })
  const bodies: Body[] = [...movable, ...(opts.fixed ?? []).map((f) => ({ ...f, fixed: true }))]
  const hasFixed = bodies.length > movable.length

  const diag = Math.hypot(wallW, wallH)
  const sigma = diag * 0.18 // long-range repulsion falloff
  const cx = wallW / 2
  const cy = wallH / 2

  /** Separate an overlapping pair along the axis of least penetration. */
  const separate = (
    a: Body,
    b: Body,
    px: number,
    py: number,
    dx: number,
    dy: number,
    k: number,
  ) => {
    const share = a.fixed || b.fixed ? 1 : 0.5
    if (px < py) {
      const push = px * k * share * Math.sign(dx || 1)
      if (!a.fixed) a.x -= push
      if (!b.fixed) b.x += push
    } else {
      const push = py * k * share * Math.sign(dy || 1)
      if (!a.fixed) a.y -= push
      if (!b.fixed) b.y += push
    }
  }

  /** One sweep of pairwise separation; returns whether anything overlapped. */
  const separationSweep = (k: number): boolean => {
    let moved = false
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]
        const b = bodies[j]
        if (a.fixed && b.fixed) continue
        let dx = b.x - a.x
        let dy = b.y - a.y
        const px = (a.w + b.w) / 2 + minGap - Math.abs(dx)
        const py = (a.h + b.h) / 2 + minGap - Math.abs(dy)
        if (px > 1e-9 && py > 1e-9) {
          moved = true
          if (dx === 0 && dy === 0) {
            dx = rand() - 0.5
            dy = rand() - 0.5
          }
          separate(a, b, px + 1e-6, py + 1e-6, dx, dy, k)
        }
      }
    }
    return moved
  }

  const groupCentroid = () => {
    let mx = 0
    let my = 0
    for (const b of movable) {
      mx += b.x
      my += b.y
    }
    return { mx: mx / movable.length, my: my / movable.length }
  }

  // Phase A: spread — repulsion pushes frames apart into the available space.
  const SPREAD_ITERS = 250
  for (let t = 0; t < SPREAD_ITERS; t++) {
    const cooling = 1 - t / SPREAD_ITERS
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]
        const b = bodies[j]
        if (a.fixed && b.fixed) continue
        let dx = b.x - a.x
        let dy = b.y - a.y
        const px = (a.w + b.w) / 2 + minGap - Math.abs(dx)
        const py = (a.h + b.h) / 2 + minGap - Math.abs(dy)

        if (px > 0 && py > 0) {
          if (dx === 0 && dy === 0) {
            dx = rand() - 0.5
            dy = rand() - 0.5
          }
          separate(a, b, px, py, dx, dy, 0.35)
        } else {
          // Clear of each other: gentle repulsion, decaying with clearance.
          const gapX = Math.max(0, -px)
          const gapY = Math.max(0, -py)
          const d = Math.hypot(gapX, gapY)
          const dist = Math.hypot(dx, dy) || 1
          const f = ((minGap * 0.6 * cooling) / (1 + (d / sigma) ** 2)) * 0.5
          const ux = dx / dist
          const uy = dy / dist
          if (!a.fixed) {
            a.x -= ux * f
            a.y -= uy * f
          }
          if (!b.fixed) {
            b.x += ux * f
            b.y += uy * f
          }
        }
      }
    }
    for (const b of movable) clampBody(b)
  }

  // Phase B: compaction — pull everything toward the group centroid while
  // separation holds, closing the accidental holes spreading leaves behind.
  for (let t = 0; t < 200; t++) {
    const { mx, my } = groupCentroid()
    for (const b of movable) {
      b.x += (mx - b.x) * 0.03
      b.y += (my - b.y) * 0.03
    }
    separationSweep(0.55)
    for (const b of movable) clampBody(b)
  }

  // Phase C: recenter the whole composition (only when nothing is pinned by the user).
  if (!hasFixed && movable.length > 0) {
    const { mx, my } = groupCentroid()
    for (const b of movable) {
      b.x += cx - mx
      b.y += cy - my
    }
  }
  for (const b of movable) clampBody(b)

  // Phase D: hard overlap resolution to guarantee separation.
  for (let t = 0; t < 120; t++) {
    const moved = separationSweep(0.55)
    for (const b of movable) clampBody(b)
    if (!moved) break
  }

  // Phase E: snap nearly-aligned frames onto shared horizontal center lines —
  // small accidental offsets read as sloppy, shared lines read as intentional.
  // Any overlap this creates is resolved along x ONLY, so the lines survive.
  const tol = clamp(minGap * 1.2, 4, 10)
  const byY = [...movable].sort((a, b) => a.y - b.y)
  let cluster: Body[] = []
  const flushCluster = () => {
    if (cluster.length > 1) {
      const mean = cluster.reduce((s, b) => s + b.y, 0) / cluster.length
      for (const b of cluster) b.y = clamp(mean, margin + b.h / 2, wallH - margin - b.h / 2)
    }
    cluster = []
  }
  for (const b of byY) {
    if (cluster.length === 0 || b.y - cluster[cluster.length - 1].y <= tol) cluster.push(b)
    else {
      flushCluster()
      cluster.push(b)
    }
  }
  flushCluster()

  for (let t = 0; t < 60; t++) {
    let moved = false
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]
        const b = bodies[j]
        if (a.fixed && b.fixed) continue
        const dx = b.x - a.x
        const px = (a.w + b.w) / 2 + minGap - Math.abs(dx)
        const py = (a.h + b.h) / 2 + minGap - Math.abs(b.y - a.y)
        if (px > 1e-9 && py > 1e-9) {
          moved = true
          const share = a.fixed || b.fixed ? 1 : 0.5
          const push = (px + 1e-6) * 0.55 * share * Math.sign(dx || 1)
          if (!a.fixed) a.x -= push
          if (!b.fixed) b.x += push
        }
      }
    }
    for (const b of movable) {
      b.x = clamp(b.x, margin + b.w / 2, wallW - margin - b.w / 2)
    }
    if (!moved) break
  }

  // If x-only resolution couldn't clear everything (e.g. a frame trapped against
  // a fixed one), fall back to unrestricted separation — correctness beats alignment.
  for (let t = 0; t < 60; t++) {
    const moved = separationSweep(0.55)
    for (const b of movable) clampBody(b)
    if (!moved) break
  }

  // Verify the result and measure how bad any residual violations are.
  let penalty = 0
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i]
    if (!b.fixed) {
      penalty += Math.max(0, b.w / 2 - b.x) + Math.max(0, b.x + b.w / 2 - wallW)
      penalty += Math.max(0, b.h / 2 - b.y) + Math.max(0, b.y + b.h / 2 - wallH)
    }
    for (let j = i + 1; j < bodies.length; j++) {
      const other = bodies[j]
      if (b.fixed && other.fixed) continue
      const px = (b.w + other.w) / 2 + (minGap - 0.5) - Math.abs(other.x - b.x)
      const py = (b.h + other.h) / 2 + (minGap - 0.5) - Math.abs(other.y - b.y)
      if (px > 0 && py > 0) penalty += Math.min(px, py)
    }
  }

  const placements: Record<string, Placement> = {}
  items.forEach((it, i) => {
    placements[it.id] = { x: movable[i].x, y: movable[i].y }
  })
  return { placements, fits: penalty === 0, penalty }
}
