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

/** Clockwise quarter turns applied to an image at render time. */
export type Rotation = 0 | 90 | 180 | 270

/** How the photo's pixel↔cm scale is established. */
export type ScaleMode = 'measured' | 'reference'

/**
 * An object of known real-world size visible in the wall photo (taped flat ON
 * the wall — anything off-plane silently corrupts the scale). `rect` marks it
 * in the image, aspect-locked to widthCm:heightCm.
 */
export interface ReferenceObject {
  presetId: string
  widthCm: number
  heightCm: number
  rect: Rect // fraction of image
}

/**
 * The wall photo and the user-selected hanging area.
 * `rect` is stored as fractions (0..1) of the image so it is resolution-independent.
 * All real-world lengths in the app are stored in cm. Scale comes either from
 * `realWidthCm` (the user measured the area's width) or from a `reference`
 * object of known size in the photo; height is always derived from pixel
 * aspect ratios (assumes a straight-on photo).
 */
export interface WallState {
  imageBlobId: string
  imageSize: Size // natural pixels
  rect: Rect // fraction of image
  realWidthCm: number
  scaleMode: ScaleMode
  reference: ReferenceObject | null
}

/**
 * One frame to hang. `crop` marks the frame's outer edge within the uploaded
 * product image (auto-detected, user-adjustable) — `outerCm` maps to this region.
 * `opening` marks where the photo goes. Both are fractions of the ORIGINAL image.
 *
 * Invariant: `crop`'s pixel aspect ratio always matches the frame's typed size AS
 * PHOTOGRAPHED — `outerCm.w / outerCm.h` normally, flipped when `rotation` is a
 * quarter turn (see `cropTargetAspect`). The typed dimensions are ground truth;
 * the crop reshapes to follow them, so the composite is never distorted when
 * rendered at real size.
 */
export interface FrameSpec {
  id: string
  name: string
  frameBlobId: string | null
  photoBlobId: string | null
  /** Natural pixel size of the frame product image, needed for aspect math. */
  frameImageSize: Size | null
  /** The frame's real size AS HUNG — already swapped when `rotation` is 90/270. */
  outerCm: Size
  crop: Rect
  opening: Rect
  openingShape: OpeningShape
  /**
   * Quarter turns to apply to the product image so the frame hangs the way the
   * user wants (a portrait product shot hung landscape). `crop`/`opening` stay
   * in ORIGINAL image space; rotation is applied last, in `composeFrame`.
   */
  rotation: Rotation
  /** Quarter turns applied to the inner photo, in original image space. */
  photoRotation: Rotation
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
