import type { OpeningShape, Rect } from '../types'

const MAX_COMPOSITE_DIM = 1200

/** Trace the opening outline (used as a clip path for the photo). */
function traceOpening(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  shape: OpeningShape,
) {
  ctx.beginPath()
  switch (shape) {
    case 'oval':
      ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
      break
    case 'rounded': {
      const r = Math.min(w, h) * 0.12
      ctx.roundRect(x, y, w, h, r)
      break
    }
    case 'arch': {
      // Straight sides with a half-ellipse cap on top (semicircular when w/2 fits).
      const capH = Math.min(w / 2, h / 2)
      ctx.moveTo(x, y + h)
      ctx.lineTo(x, y + capH)
      ctx.ellipse(x + w / 2, y + capH, w / 2, capH, 0, Math.PI, Math.PI * 2)
      ctx.lineTo(x + w, y + h)
      ctx.closePath()
      break
    }
    default:
      ctx.rect(x, y, w, h)
  }
}

/**
 * Renders the final frame image: the `crop` region of the product photo, with the
 * user's photo drawn on top of the `opening` region using object-fit: cover cropping
 * (covering whatever placeholder/mat the product image contains), clipped to the
 * opening's shape. `crop` and `opening` are fractions of the ORIGINAL frame image.
 */
export async function composeFrame(
  frameBlob: Blob,
  photoBlob: Blob | null,
  crop: Rect,
  opening: Rect,
  shape: OpeningShape = 'rect',
): Promise<Blob> {
  const frame = await createImageBitmap(frameBlob)
  try {
    const srcX = crop.x * frame.width
    const srcY = crop.y * frame.height
    const srcW = Math.max(1, crop.w * frame.width)
    const srcH = Math.max(1, crop.h * frame.height)

    const scale = Math.min(1, MAX_COMPOSITE_DIM / Math.max(srcW, srcH))
    const outW = Math.max(1, Math.round(srcW * scale))
    const outH = Math.max(1, Math.round(srcH * scale))

    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2d canvas context unavailable')

    ctx.drawImage(frame, srcX, srcY, srcW, srcH, 0, 0, outW, outH)

    if (photoBlob) {
      const photo = await createImageBitmap(photoBlob)
      try {
        // Opening in output coords (original-image fractions → crop-relative → output px).
        const ox = ((opening.x * frame.width - srcX) / srcW) * outW
        const oy = ((opening.y * frame.height - srcY) / srcH) * outH
        const ow = ((opening.w * frame.width) / srcW) * outW
        const oh = ((opening.h * frame.height) / srcH) * outH

        if (ow > 1 && oh > 1) {
          // object-fit: cover — scale to fill the opening, center-crop the excess.
          const s = Math.max(ow / photo.width, oh / photo.height)
          const cw = ow / s
          const ch = oh / s
          const cx = (photo.width - cw) / 2
          const cy = (photo.height - ch) / 2
          ctx.save()
          traceOpening(ctx, ox, oy, ow, oh, shape)
          ctx.clip()
          ctx.drawImage(photo, cx, cy, cw, ch, ox, oy, ow, oh)
          ctx.restore()
        }
      } finally {
        photo.close()
      }
    }

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('canvas.toBlob failed')
    return blob
  } finally {
    frame.close()
  }
}
