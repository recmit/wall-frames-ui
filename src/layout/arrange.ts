import type { Placement } from '../types'
import { clamp, type CenterRect } from '../utils/geometry'

export interface ArrangeItem {
  id: string
  w: number // cm
  h: number // cm
}

export interface ArrangeOptions {
  seed: number
  /** Minimum clearance between frames, cm. Also used as the wall-edge margin. */
  minGap?: number
  /** Already-placed frames that repel the others but do not move. */
  fixed?: CenterRect[]
}

export interface ArrangeResult {
  placements: Record<string, Placement>
  /** False when the frames could not be laid out without overlaps/overflow. */
  fits: boolean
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
 * Force-directed layout. A single attempt runs seeded random placement followed by
 * iterative relaxation:
 *  - hard pairwise separation (rects inflated by minGap) along the axis of least penetration,
 *  - a soft long-range repulsion so frames spread out instead of clumping,
 *  - weak per-frame centering plus group-centroid centering so the composition stays balanced,
 *  - containment by clamping centers so frames stay inside the wall (minus margin).
 * Rarely, a bad initialization deadlocks (frames trapped between neighbors and a wall), so
 * `arrange` retries with seeds derived deterministically from the input seed and returns the
 * first attempt that fits. Pure and synchronous; instant for realistic frame counts.
 */
export function arrange(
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
  const margin = Math.min(minGap, wallW / 20, wallH / 20)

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

  const ITERS = 400
  for (let t = 0; t < ITERS; t++) {
    const cooling = 1 - t / ITERS

    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]
        const b = bodies[j]
        if (a.fixed && b.fixed) continue
        let dx = b.x - a.x
        let dy = b.y - a.y
        // penetration along each axis when rects (inflated by minGap) overlap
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

    // Weak individual centering keeps lone frames from hugging corners.
    for (const b of movable) {
      b.x += (cx - b.x) * 0.008 * cooling
      b.y += (cy - b.y) * 0.008 * cooling
    }
    // Recenter the group as a whole so the composition stays balanced.
    if (movable.length > 0) {
      let mx = 0
      let my = 0
      for (const b of movable) {
        mx += b.x
        my += b.y
      }
      mx /= movable.length
      my /= movable.length
      for (const b of movable) {
        b.x += (cx - mx) * 0.05 * cooling
        b.y += (cy - my) * 0.05 * cooling
      }
    }
    for (const b of movable) clampBody(b)
  }

  // Final pass: pure overlap resolution (no soft forces) to guarantee separation.
  for (let t = 0; t < 120; t++) {
    let moved = false
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]
        const b = bodies[j]
        if (a.fixed && b.fixed) continue
        const dx = b.x - a.x
        const dy = b.y - a.y
        const px = (a.w + b.w) / 2 + minGap - Math.abs(dx)
        const py = (a.h + b.h) / 2 + minGap - Math.abs(dy)
        if (px > 1e-9 && py > 1e-9) {
          moved = true
          separate(a, b, px + 1e-6, py + 1e-6, dx, dy, 0.55)
        }
      }
    }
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
