export interface Size {
  w: number
  h: number
}

/** Axis-aligned rectangle. Units depend on context (image fraction, cm, px). */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type Unit = 'cm' | 'in'

/** Shape of the mat opening a photo shows through. */
export type OpeningShape = 'rect' | 'rounded' | 'oval' | 'arch'

/**
 * The wall photo and the user-selected hanging area.
 * `rect` is stored as fractions (0..1) of the image so it is resolution-independent.
 * All real-world lengths in the app are stored in cm; `realWidthCm` is the measured
 * width of `rect`, and its height is derived from the pixel aspect ratio
 * (assumes a straight-on photo).
 */
export interface WallState {
  imageBlobId: string
  imageSize: Size // natural pixels
  rect: Rect // fraction of image
  realWidthCm: number
}

/**
 * One frame to hang. `crop` marks the frame's outer edge within the uploaded
 * product image (auto-detected, user-adjustable) — `outerCm` maps to this region.
 * `opening` marks where the photo goes. Both are fractions of the ORIGINAL image.
 *
 * Invariant: `crop`'s pixel aspect ratio always matches `outerCm.w / outerCm.h`
 * (the typed dimensions are ground truth; the crop reshapes to follow them),
 * so the composite is never distorted when rendered at real size.
 */
export interface FrameSpec {
  id: string
  name: string
  frameBlobId: string | null
  photoBlobId: string | null
  /** Natural pixel size of the frame product image, needed for aspect math. */
  frameImageSize: Size | null
  outerCm: Size
  crop: Rect
  opening: Rect
  openingShape: OpeningShape
  /**
   * Pixel aspect (w/h) of the auto-detected frame outline, kept raw so the UI
   * can warn when it disagrees with the typed dimensions. Null when detection
   * failed or hasn't run.
   */
  detectedAspectPx: number | null
  compositeBlobId: string | null
}

/** Position of a frame's CENTER in cm, relative to the wall rect's top-left corner. */
export interface Placement {
  x: number
  y: number
}
