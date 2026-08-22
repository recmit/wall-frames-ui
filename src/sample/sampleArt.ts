/**
 * The example project's imagery, drawn with canvas at load time rather than
 * shipped as files: the app stays a dependency-free static site with no binary
 * assets, and the sample survives any change to storage or the project format.
 */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  const ctx = el.getContext('2d')
  if (!ctx) throw new Error('2d canvas context unavailable')
  return [el, ctx]
}

function toBlob(el: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    el.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('canvas.toBlob failed'))),
      'image/jpeg',
      0.9,
    ),
  )
}

function linear(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: Array<[number, string]>,
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1)
  for (const [at, color] of stops) g.addColorStop(at, color)
  return g
}

/**
 * Faint monochrome speckle, so flat fills read as painted surface or film grain.
 * Written straight into pixel data with an integer hash — the obvious
 * `sin(x*a + y*b)` trick aliases into visible diagonal moiré on a pixel grid.
 */
function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number) {
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = (x * 374761393 + y * 668265263) | 0
      n = (n ^ (n >> 13)) * 1274126177
      n = (n ^ (n >> 16)) & 0xff
      const delta = (n - 128) * amount
      const i = (y * w + x) * 4
      d[i] += delta
      d[i + 1] += delta
      d[i + 2] += delta
    }
  }
  ctx.putImageData(img, 0, 0)
}

/** A ridge line across the canvas, filled downwards — mountains, dunes, waves. */
function ridge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  baseY: number,
  amplitude: number,
  wavelength: number,
  phase: number,
  fill: string | CanvasGradient,
) {
  ctx.beginPath()
  ctx.moveTo(0, h)
  for (let x = 0; x <= w; x += 4) {
    const t = (x / wavelength) * Math.PI * 2 + phase
    const y = baseY + Math.sin(t) * amplitude + Math.sin(t * 2.3) * amplitude * 0.35
    ctx.lineTo(x, y)
  }
  ctx.lineTo(w, h)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
}

/**
 * The wall photo: a warm painted wall lit from the left, with a sofa and a floor
 * lamp below it — the furniture is the point, since it shows why the hanging area
 * is a region you mark rather than the whole photo.
 */
export async function drawWall(): Promise<Blob> {
  const w = 1600
  const h = 1100
  const [el, ctx] = canvas(w, h)

  ctx.fillStyle = '#e9e4db'
  ctx.fillRect(0, 0, w, h)
  // Daylight falling from a window to the left.
  ctx.fillStyle = linear(ctx, 0, 0, w, h * 0.8, [
    [0, 'rgba(255,252,244,0.85)'],
    [0.45, 'rgba(255,250,240,0.25)'],
    [1, 'rgba(120,105,90,0.16)'],
  ])
  ctx.fillRect(0, 0, w, h)
  grain(ctx, w, h, 0.045)

  // Floor and skirting board.
  const floorY = h * 0.86
  ctx.fillStyle = '#c9b79f'
  ctx.fillRect(0, floorY, w, h - floorY)
  ctx.fillStyle = linear(ctx, 0, floorY, w, h, [
    [0, 'rgba(255,255,255,0.25)'],
    [1, 'rgba(90,70,50,0.18)'],
  ])
  ctx.fillRect(0, floorY, w, h - floorY)
  ctx.fillStyle = '#f4f1ea'
  ctx.fillRect(0, floorY - 26, w, 26)
  ctx.fillStyle = 'rgba(0,0,0,0.10)'
  ctx.fillRect(0, floorY - 4, w, 4)

  // Sofa.
  const sx = 150
  const sy = floorY - 250
  ctx.fillStyle = 'rgba(60,50,40,0.13)' // contact shadow
  ctx.beginPath()
  ctx.ellipse(sx + 340, floorY + 14, 380, 26, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#5d7a72'
  ctx.beginPath()
  ctx.roundRect(sx, sy, 680, 210, [26, 26, 10, 10])
  ctx.fill()
  ctx.fillStyle = '#6b8a81'
  ctx.beginPath()
  ctx.roundRect(sx + 22, sy + 70, 636, 120, 20)
  ctx.fill()
  for (const cx of [sx + 150, sx + 340, sx + 530]) {
    ctx.fillStyle = 'rgba(255,255,255,0.10)'
    ctx.beginPath()
    ctx.roundRect(cx - 88, sy + 78, 176, 104, 16)
    ctx.fill()
  }
  ctx.fillStyle = '#4a635c'
  ctx.fillRect(sx + 40, sy + 205, 26, 48)
  ctx.fillRect(sx + 614, sy + 205, 26, 48)

  // Floor lamp on the right.
  const lx = 1330
  ctx.strokeStyle = '#8a7f6f'
  ctx.lineWidth = 8
  ctx.beginPath()
  ctx.moveTo(lx, floorY)
  ctx.lineTo(lx, floorY - 330)
  ctx.stroke()
  ctx.fillStyle = '#e7d9bd'
  ctx.beginPath()
  ctx.moveTo(lx - 78, floorY - 330)
  ctx.lineTo(lx + 78, floorY - 330)
  ctx.lineTo(lx + 54, floorY - 440)
  ctx.lineTo(lx - 54, floorY - 440)
  ctx.closePath()
  ctx.fill()
  const glow = ctx.createRadialGradient(lx, floorY - 350, 10, lx, floorY - 350, 260)
  glow.addColorStop(0, 'rgba(255,240,200,0.42)')
  glow.addColorStop(1, 'rgba(255,240,200,0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(lx, floorY - 350, 260, 0, Math.PI * 2)
  ctx.fill()

  // Corner falloff, so the wall doesn't read as a flat swatch.
  const vignette = ctx.createRadialGradient(
    w * 0.42,
    h * 0.38,
    h * 0.2,
    w * 0.42,
    h * 0.38,
    h * 1.0,
  )
  vignette.addColorStop(0, 'rgba(0,0,0,0)')
  vignette.addColorStop(1, 'rgba(40,30,20,0.16)')
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, w, h)

  return toBlob(el)
}

export type FrameStyle = 'black' | 'oak' | 'white' | 'gold' | 'walnut'

const FRAME_COLORS: Record<FrameStyle, { outer: string; inner: string; mat: string }> = {
  black: { outer: '#242424', inner: '#3a3a3a', mat: '#f6f4ef' },
  oak: { outer: '#c69a63', inner: '#a97f4b', mat: '#f7f5f0' },
  white: { outer: '#f2f0eb', inner: '#dad6cd', mat: '#ffffff' },
  gold: { outer: '#c9a44c', inner: '#a8832f', mat: '#f8f5ec' },
  walnut: { outer: '#6b4a33', inner: '#4e3524', mat: '#f4efe6' },
}

/**
 * A frame's product photo: the frame shot straight-on, centered on a white
 * studio background with padding — exactly the shape the crop detector expects,
 * so the sample exercises the real pipeline instead of a special case.
 */
export async function drawFrameProduct(
  style: FrameStyle,
  aspect: number, // w/h of the frame's outer edge
  matFraction: number, // mat width as a fraction of the frame's shorter side
): Promise<{
  blob: Blob
  crop: { x: number; y: number; w: number; h: number }
  opening: { x: number; y: number; w: number; h: number }
}> {
  const size = 1000
  const [el, ctx] = canvas(size, size)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)

  // Fit the frame into the middle ~78% of the canvas, keeping its aspect.
  const maxSpan = size * 0.78
  const fw = aspect >= 1 ? maxSpan : maxSpan * aspect
  const fh = aspect >= 1 ? maxSpan / aspect : maxSpan
  const fx = (size - fw) / 2
  const fy = (size - fh) / 2
  const c = FRAME_COLORS[style]

  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.16)'
  ctx.shadowBlur = 26
  ctx.shadowOffsetY = 10
  ctx.fillStyle = c.outer
  ctx.fillRect(fx, fy, fw, fh)
  ctx.restore()

  // Moulding: a lighter bevel inside the outer edge.
  const moulding = Math.min(fw, fh) * 0.055
  ctx.fillStyle = c.inner
  ctx.fillRect(fx + moulding, fy + moulding, fw - moulding * 2, fh - moulding * 2)
  ctx.fillStyle = c.mat
  const mat = Math.min(fw, fh) * matFraction
  ctx.fillRect(fx + mat, fy + mat, fw - mat * 2, fh - mat * 2)
  // Bevel line where the mat meets the opening.
  ctx.strokeStyle = 'rgba(0,0,0,0.10)'
  ctx.lineWidth = 2
  ctx.strokeRect(fx + mat, fy + mat, fw - mat * 2, fh - mat * 2)
  // Placeholder print, so an unassigned frame still looks like a frame.
  ctx.fillStyle = '#e8e4db'
  ctx.fillRect(fx + mat + 2, fy + mat + 2, fw - mat * 2 - 4, fh - mat * 2 - 4)

  return {
    blob: await toBlob(el),
    crop: { x: fx / size, y: fy / size, w: fw / size, h: fh / size },
    opening: {
      x: (fx + mat) / size,
      y: (fy + mat) / size,
      w: (fw - mat * 2) / size,
      h: (fh - mat * 2) / size,
    },
  }
}

export type PhotoKind = 'peaks' | 'sunset' | 'dunes' | 'botanical' | 'shapes' | 'harbour'

/** The photos that go inside the frames — small procedural scenes, one per frame. */
export async function drawPhoto(kind: PhotoKind, w = 1000, h = 1250): Promise<Blob> {
  const [el, ctx] = canvas(w, h)

  switch (kind) {
    case 'peaks': {
      ctx.fillStyle = linear(ctx, 0, 0, 0, h, [
        [0, '#2b3a55'],
        [0.45, '#7b6a86'],
        [0.72, '#e2a08a'],
        [1, '#f3cdae'],
      ])
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = 'rgba(255,240,220,0.95)'
      ctx.beginPath()
      ctx.arc(w * 0.66, h * 0.34, w * 0.075, 0, Math.PI * 2)
      ctx.fill()
      ridge(ctx, w, h, h * 0.62, h * 0.045, w * 1.6, 0.6, 'rgba(70,72,96,0.75)')
      ridge(ctx, w, h, h * 0.72, h * 0.05, w * 1.1, 2.4, 'rgba(48,52,72,0.9)')
      ridge(ctx, w, h, h * 0.83, h * 0.035, w * 0.8, 4.1, '#242a3c')
      break
    }
    case 'sunset': {
      ctx.fillStyle = linear(ctx, 0, 0, 0, h, [
        [0, '#f6b26b'],
        [0.5, '#ef7f57'],
        [0.62, '#c95b52'],
        [1, '#5d3350'],
      ])
      ctx.fillRect(0, 0, w, h)
      const sunY = h * 0.52
      ctx.fillStyle = '#ffe2a8'
      ctx.beginPath()
      ctx.arc(w / 2, sunY, w * 0.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(93,51,80,0.92)'
      ctx.fillRect(0, h * 0.66, w, h * 0.34)
      // Reflection: broken bands of light on the water.
      ctx.fillStyle = 'rgba(255,214,150,0.5)'
      for (let i = 0; i < 12; i++) {
        const y = h * 0.68 + i * (h * 0.024)
        const bw = w * (0.34 - i * 0.02) * (i % 2 ? 0.7 : 1)
        ctx.fillRect(w / 2 - bw / 2, y, Math.max(8, bw), 6)
      }
      break
    }
    case 'dunes': {
      ctx.fillStyle = linear(ctx, 0, 0, 0, h, [
        [0, '#f2e6d0'],
        [1, '#e3c9a4'],
      ])
      ctx.fillRect(0, 0, w, h)
      ridge(ctx, w, h, h * 0.5, h * 0.06, w * 1.4, 1.2, '#dcbb92')
      ridge(ctx, w, h, h * 0.66, h * 0.05, w * 1.0, 3.0, '#c9a074')
      ridge(ctx, w, h, h * 0.82, h * 0.04, w * 0.7, 5.2, '#a87f57')
      ctx.fillStyle = 'rgba(255,255,255,0.35)'
      ctx.beginPath()
      ctx.arc(w * 0.3, h * 0.2, w * 0.09, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'botanical': {
      ctx.fillStyle = '#f0ece1'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#3f5f45'
      ctx.lineWidth = w * 0.012
      ctx.beginPath()
      ctx.moveTo(w * 0.5, h * 0.94)
      ctx.quadraticCurveTo(w * 0.46, h * 0.55, w * 0.52, h * 0.12)
      ctx.stroke()
      // Leaves alternating along the stem.
      for (let i = 0; i < 9; i++) {
        const t = 0.16 + i * 0.085
        const y = h * (0.94 - t * 0.86)
        const x = w * (0.5 + (i % 2 ? 0.005 : -0.005))
        const dir = i % 2 ? 1 : -1
        const len = w * (0.3 - i * 0.02)
        ctx.fillStyle = i % 2 ? '#4d7355' : '#3f5f45'
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.quadraticCurveTo(x + dir * len * 0.6, y - h * 0.05, x + dir * len, y - h * 0.055)
        ctx.quadraticCurveTo(x + dir * len * 0.55, y + h * 0.02, x, y)
        ctx.fill()
      }
      break
    }
    case 'shapes': {
      ctx.fillStyle = '#efe7dc'
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#d8654f'
      ctx.beginPath()
      ctx.arc(w * 0.36, h * 0.36, w * 0.22, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#2f4858'
      ctx.beginPath()
      ctx.moveTo(w * 0.58, h * 0.62)
      ctx.lineTo(w * 0.9, h * 0.62)
      ctx.lineTo(w * 0.9, h * 0.24)
      ctx.arc(w * 0.74, h * 0.24, w * 0.16, 0, Math.PI, true)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#e9b44c'
      ctx.fillRect(w * 0.14, h * 0.68, w * 0.34, h * 0.2)
      break
    }
    case 'harbour': {
      ctx.fillStyle = linear(ctx, 0, 0, 0, h, [
        [0, '#cfe3ea'],
        [0.55, '#9fc4d2'],
        [0.56, '#4f7f92'],
        [1, '#2d5364'],
      ])
      ctx.fillRect(0, 0, w, h)
      // Distant town: a row of simple gabled houses on the waterline.
      const baseY = h * 0.56
      const colors = ['#e8dcc8', '#dcc6ac', '#cbb69c', '#efe3d0']
      for (let i = 0; i < 9; i++) {
        const bw = w * 0.09
        const x = i * bw * 1.06 + w * 0.03
        const bh = h * (0.07 + ((i * 37) % 5) * 0.014)
        ctx.fillStyle = colors[i % colors.length]
        ctx.fillRect(x, baseY - bh, bw, bh)
        ctx.beginPath()
        ctx.moveTo(x - 4, baseY - bh)
        ctx.lineTo(x + bw / 2, baseY - bh - h * 0.03)
        ctx.lineTo(x + bw + 4, baseY - bh)
        ctx.closePath()
        ctx.fillStyle = '#8c6b57'
        ctx.fill()
      }
      ctx.fillStyle = 'rgba(255,255,255,0.22)'
      for (let i = 0; i < 14; i++) {
        const y = baseY + h * 0.02 + i * h * 0.028
        ctx.fillRect(w * (0.05 + (i % 3) * 0.08), y, w * (0.2 - i * 0.008), 5)
      }
      break
    }
  }

  grain(ctx, w, h, 0.03)
  return toBlob(el)
}
