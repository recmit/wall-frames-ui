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
 */
export interface FrameSpec {
  id: string
  name: string
  frameBlobId: string | null
  photoBlobId: string | null
  outerCm: Size
  crop: Rect
  opening: Rect
  compositeBlobId: string | null
}

/** Position of a frame's CENTER in cm, relative to the wall rect's top-left corner. */
export interface Placement {
  x: number
  y: number
}
