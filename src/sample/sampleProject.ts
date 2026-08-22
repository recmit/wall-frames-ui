import type { FrameSpec, OpeningShape, Rotation, Size, WallState } from '../types'
import { drawFrameProduct, drawPhoto, drawWall, type FrameStyle, type PhotoKind } from './sampleArt'

/**
 * The example gallery wall. Chosen to demonstrate the features rather than to be
 * pretty in isolation: a mix of portrait/landscape/square sizes, every opening
 * shape, and a frame hung a quarter turn round with its print counter-turned.
 */
interface SampleFrame {
  name: string
  style: FrameStyle
  /** Real outer size in cm, AS HUNG. */
  outerCm: Size
  matFraction: number
  openingShape: OpeningShape
  rotation: Rotation
  /** Turn applied to the print itself; defaults to none. */
  photoRotation?: Rotation
  photo: PhotoKind | null
  /** Portrait photos are 1000×1250; landscape ones swap that. */
  photoLandscape?: boolean
}

const SAMPLE_FRAMES: SampleFrame[] = [
  {
    name: 'Big black 40 × 50',
    style: 'black',
    outerCm: { w: 40, h: 50 },
    matFraction: 0.1,
    openingShape: 'rect',
    rotation: 0,
    photo: 'peaks',
  },
  {
    name: 'Oak A4',
    style: 'oak',
    outerCm: { w: 21, h: 30 },
    matFraction: 0.07,
    openingShape: 'rect',
    rotation: 0,
    photo: 'botanical',
  },
  {
    name: 'White square, oval mat',
    style: 'white',
    outerCm: { w: 30, h: 30 },
    matFraction: 0.13,
    openingShape: 'oval',
    rotation: 0,
    photo: 'sunset',
  },
  {
    // Landscape: the product shot is landscape too, so no rotation is involved.
    name: 'Gold landscape 50 × 40',
    style: 'gold',
    outerCm: { w: 50, h: 40 },
    matFraction: 0.09,
    openingShape: 'rect',
    rotation: 0,
    photo: 'harbour',
    photoLandscape: true,
  },
  {
    // Shot portrait, hung landscape — this is the rotation feature.
    name: 'Walnut, hung sideways',
    style: 'walnut',
    outerCm: { w: 24, h: 18 },
    matFraction: 0.08,
    openingShape: 'rounded',
    rotation: 90,
    // Counter-turned so the print stays upright inside the turned frame — which
    // is exactly what the photo-rotation control is for.
    photoRotation: 270,
    photo: 'dunes',
  },
  {
    name: 'Small arch 13 × 18',
    style: 'white',
    outerCm: { w: 13, h: 18 },
    matFraction: 0.1,
    openingShape: 'arch',
    rotation: 0,
    photo: 'shapes',
  },
]

/** The wall photo is 1600×1100; this area sits above the sofa. */
const SAMPLE_WALL_RECT = { x: 0.08, y: 0.08, w: 0.62, h: 0.5 }
const SAMPLE_WALL_WIDTH_CM = 210

export interface SampleAssets {
  wall: { blob: Blob; state: Omit<WallState, 'imageBlobId'> }
  frames: Array<{
    frameBlob: Blob
    photoBlob: Blob | null
    spec: Omit<FrameSpec, 'id' | 'frameBlobId' | 'photoBlobId' | 'compositeBlobId'>
  }>
}

/**
 * Render every image the example needs and pair it with its spec. Pure data —
 * the store owns saving blobs, compositing and arranging.
 */
export async function buildSampleAssets(): Promise<SampleAssets> {
  const wallBlob = await drawWall()
  const wallImageSize = { w: 1600, h: 1100 }

  const frames = await Promise.all(
    SAMPLE_FRAMES.map(async (f) => {
      // The product photo shows the frame as photographed, so a turned frame's
      // image is still portrait — its outerCm is the size on the wall.
      const shot = f.rotation % 180 === 0 ? f.outerCm : { w: f.outerCm.h, h: f.outerCm.w }
      const product = await drawFrameProduct(f.style, shot.w / shot.h, f.matFraction)
      const photoBlob = f.photo
        ? await drawPhoto(
            f.photo,
            ...(f.photoLandscape ? ([1250, 1000] as const) : ([1000, 1250] as const)),
          )
        : null
      return {
        frameBlob: product.blob,
        photoBlob,
        spec: {
          name: f.name,
          frameImageSize: { w: 1000, h: 1000 },
          outerCm: f.outerCm,
          crop: product.crop,
          opening: product.opening,
          openingShape: f.openingShape,
          rotation: f.rotation,
          photoRotation: f.photoRotation ?? 0,
          // Drawn to the requested shape, so detection and dimensions agree exactly.
          detectedAspectPx: product.crop.w / product.crop.h,
        },
      }
    }),
  )

  return {
    wall: {
      blob: wallBlob,
      state: {
        imageSize: wallImageSize,
        rect: SAMPLE_WALL_RECT,
        realWidthCm: SAMPLE_WALL_WIDTH_CM,
        scaleMode: 'measured',
        reference: null,
      },
    },
    frames,
  }
}
