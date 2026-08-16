import { create } from 'zustand'
import type {
  FrameSpec,
  OpeningShape,
  Placement,
  Rect,
  Rotation,
  ScaleMode,
  Size,
  Unit,
  WallState,
} from '../types'
import { arrange, type ArrangeStyle } from '../layout/arrange'
import { composeFrame } from '../compositing/composeFrame'
import { detectFromBlob } from '../extraction/detect'
import { buildSampleAssets } from '../sample/sampleProject'
import { DEFAULT_WALL_RECT, detectWallAreaFromBlob } from '../extraction/detectWallArea'
import {
  clampFractionRect,
  cropTargetAspect,
  insetRect,
  rectPixelAspect,
  reshapeRectToAspect,
  turnRotation,
  wallRealSizeCm,
} from '../utils/geometry'
import { referencePreset } from '../utils/referenceObjects'
import {
  clearAll,
  deleteBlob,
  getBlob,
  loadSnapshot,
  putBlob,
  referencedBlobIds,
  scheduleSaveSnapshot,
  type Snapshot,
} from './persist'
import {
  decodeBlob,
  encodeBlob,
  missingBlobIds,
  parseProjectFile,
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  serializeProjectFile,
  type EncodedBlob,
} from './projectFile'

export const DEFAULT_MIN_GAP_CM = 5

interface AppStore {
  hydrated: boolean
  unit: Unit
  wall: WallState | null
  frames: FrameSpec[]
  placements: Record<string, Placement>
  seed: number
  style: ArrangeStyle
  /** blobId → object URL for anything renderable this session. */
  blobUrls: Record<string, string>
  minGapCm: number

  hydrate: () => Promise<void>
  setUnit: (unit: Unit) => void
  setMinGap: (cm: number) => void

  setWallImage: (file: Blob) => Promise<void>
  setWallRect: (rect: Rect) => void
  /**
   * Re-run the wall-area heuristic on the current photo. Resolves false when it
   * finds nothing convincing, leaving the user's rect alone (the UI says so).
   */
  suggestWallRect: () => Promise<boolean>
  setRealWidthCm: (cm: number) => void
  setScaleMode: (mode: ScaleMode) => void
  setReferencePreset: (presetId: string) => void
  /** Custom object dimensions; the marking rect reshapes via snapReferenceRect. */
  setReferenceSize: (size: Size) => void
  /** Reshape the marking rect to the object's aspect (debounced after size edits). */
  snapReferenceRect: () => void
  setReferenceRect: (rect: Rect) => void
  rotateReference: () => void

  addFrame: () => string
  updateFrame: (id: string, patch: Partial<FrameSpec>) => void
  setFrameImage: (id: string, file: Blob) => Promise<void>
  setFramePhoto: (id: string, file: Blob) => Promise<void>
  setFrameDimensions: (id: string, outerCm: Size) => void
  /**
   * Reshape the crop to match the typed dimensions (the FrameSpec invariant).
   * Called debounced after dimension edits so intermediate keystrokes (e.g. the
   * "5" on the way to "50") never clamp the crop against the image bounds.
   */
  snapFrameCrop: (id: string) => void
  setOpeningShape: (id: string, shape: OpeningShape) => Promise<void>
  /**
   * Hang the frame a quarter turn round: the product image is rotated at render
   * time and `outerCm` swaps, so the wall sees the real landscape/portrait size.
   * The crop needs no reshaping — both sides of its invariant flip together.
   */
  rotateFrame: (id: string) => Promise<void>
  /** Rotate the photo inside the opening a quarter turn. */
  rotateFramePhoto: (id: string) => Promise<void>
  recompositeFrame: (id: string) => Promise<void>
  duplicateFrame: (id: string) => void
  removeFrame: (id: string) => void

  setStyle: (style: ArrangeStyle) => void
  shuffle: () => void
  arrangeMissing: () => void
  movePlacement: (frameId: string, p: Placement) => void

  /** The whole project — snapshot plus images — as one downloadable file. */
  exportProject: () => Promise<Blob>
  /** Replace the current project with the contents of a saved project file. */
  importProject: (file: Blob) => Promise<{ missingImages: number }>
  /**
   * Replace the project with the built-in example wall (images drawn on the fly
   * in `sample/`, so nothing binary ships with the app).
   */
  loadSampleProject: () => Promise<void>
  resetProject: () => Promise<void>
}

function newId(): string {
  return crypto.randomUUID()
}

async function imageSizeOf(blob: Blob): Promise<Size> {
  const bmp = await createImageBitmap(blob)
  const size = { w: bmp.width, h: bmp.height }
  bmp.close()
  return size
}

/** Placeholder size a frame starts with, until the user types real dimensions. */
const DEFAULT_OUTER_CM: Size = { w: 30, h: 40 }

function isDefaultSize(size: Size): boolean {
  return size.w === DEFAULT_OUTER_CM.w && size.h === DEFAULT_OUTER_CM.h
}

/**
 * A placeholder size with the given pixel aspect, keeping the default's longer
 * side. `rotation` is how the frame will hang, so the result is the size AS HUNG.
 */
function sizeForAspect(aspectPx: number, rotation: Rotation = 0): Size {
  const long = Math.max(DEFAULT_OUTER_CM.w, DEFAULT_OUTER_CM.h)
  const shot =
    aspectPx >= 1
      ? { w: long, h: Math.round(long / aspectPx) }
      : { w: Math.round(long * aspectPx), h: long }
  return rotation % 180 === 0 ? shot : { w: shot.h, h: shot.w }
}

/** A frame is ready to hang once it has an image and a rendered composite. */
export function isFrameReady(f: FrameSpec): boolean {
  return f.frameBlobId !== null && f.compositeBlobId !== null
}

/** Crop aspect must follow the typed dimensions (see FrameSpec invariant). */
function snapCropToDimensions(f: FrameSpec): Rect {
  if (!f.frameImageSize) return f.crop
  return reshapeRectToAspect(f.crop, cropTargetAspect(f.outerCm, f.rotation), f.frameImageSize)
}

/** Fill in fields added after a snapshot was written. */
function normalizeFrame(f: FrameSpec): FrameSpec {
  return {
    ...f,
    frameImageSize: f.frameImageSize ?? null,
    openingShape: f.openingShape ?? 'rect',
    detectedAspectPx: f.detectedAspectPx ?? null,
    rotation: f.rotation ?? 0,
    photoRotation: f.photoRotation ?? 0,
  }
}

function normalizeWall(w: WallState | null): WallState | null {
  if (!w) return null
  return { ...w, scaleMode: w.scaleMode ?? 'measured', reference: w.reference ?? null }
}

/** A fresh marking rect for a reference object: small, centered, correct aspect. */
function makeReferenceRect(wall: WallState, widthCm: number, heightCm: number): Rect {
  const wFrac = 0.15
  const hFrac = (wFrac * wall.imageSize.w * heightCm) / (widthCm * wall.imageSize.h)
  return clampFractionRect({ x: 0.5 - wFrac / 2, y: 0.5 - hFrac / 2, w: wFrac, h: hFrac }, 0.01)
}

export const useAppStore = create<AppStore>((set, get) => {
  /** Store a blob and make it renderable; returns its id. */
  async function saveBlob(blob: Blob): Promise<string> {
    const id = newId()
    await putBlob(id, blob)
    const url = URL.createObjectURL(blob)
    set((s) => ({ blobUrls: { ...s.blobUrls, [id]: url } }))
    return id
  }

  /** Delete blobs that nothing references anymore (after a removal/replacement). */
  function gcBlobs() {
    const s = get()
    const referenced = referencedBlobIds(s)
    const urls = { ...s.blobUrls }
    let changed = false
    for (const id of Object.keys(urls)) {
      if (!referenced.has(id)) {
        URL.revokeObjectURL(urls[id])
        delete urls[id]
        changed = true
        void deleteBlob(id)
      }
    }
    if (changed) set({ blobUrls: urls })
  }

  /**
   * Make a stored snapshot the live project: pull its blobs out of IndexedDB,
   * normalize fields added since it was written, and enforce the crop-aspect
   * invariant. Shared by startup hydration and project-file import — the blobs
   * must already be in IndexedDB before this runs.
   */
  async function adoptSnapshot(snap: Snapshot): Promise<void> {
    const frames = snap.frames.map(normalizeFrame)
    const blobUrls: Record<string, string> = {}
    const ids = referencedBlobIds({ wall: snap.wall, frames })
    await Promise.all(
      [...ids].map(async (id) => {
        const blob = await getBlob(id)
        if (blob) blobUrls[id] = URL.createObjectURL(blob)
      }),
    )
    // Backfill image sizes for frames saved before the field existed.
    await Promise.all(
      frames.map(async (f, i) => {
        if (!f.frameImageSize && f.frameBlobId) {
          const blob = await getBlob(f.frameBlobId)
          if (blob) frames[i] = { ...f, frameImageSize: await imageSizeOf(blob) }
        }
      }),
    )
    set({
      unit: snap.unit,
      wall: normalizeWall(snap.wall),
      frames,
      placements: snap.placements,
      seed: snap.seed,
      style: snap.style ?? 'organic',
      blobUrls,
    })
    // Enforce the crop-aspect invariant on frames from before the lock existed;
    // recomposite the ones that actually change.
    for (const f of get().frames) {
      const snapped = snapCropToDimensions(f)
      if (snapped !== f.crop) {
        const drift = Math.abs(snapped.w - f.crop.w) + Math.abs(snapped.h - f.crop.h)
        if (drift > 1e-4) {
          get().updateFrame(f.id, { crop: snapped })
          void get().recompositeFrame(f.id)
        }
      }
    }
  }

  function currentSnapshot(): Snapshot {
    const s = get()
    return {
      version: 1,
      unit: s.unit,
      wall: s.wall,
      frames: s.frames,
      placements: s.placements,
      seed: s.seed,
      style: s.style,
    }
  }

  function runArrange(seed: number, opts: { onlyMissing: boolean; style: ArrangeStyle }) {
    const s = get()
    if (!s.wall) return
    const wallSize = wallRealSizeCm(s.wall)
    const ready = s.frames.filter(isFrameReady)
    const toPlace = opts.onlyMissing ? ready.filter((f) => !s.placements[f.id]) : ready
    if (toPlace.length === 0) return
    const fixed = opts.onlyMissing
      ? ready
          .filter((f) => s.placements[f.id])
          .map((f) => ({ ...s.placements[f.id], w: f.outerCm.w, h: f.outerCm.h }))
      : []
    const result = arrange(
      toPlace.map((f) => ({ id: f.id, w: f.outerCm.w, h: f.outerCm.h })),
      wallSize.w,
      wallSize.h,
      { seed, minGap: s.minGapCm, fixed, style: opts.style },
    )
    set((state) => ({
      seed,
      placements: { ...state.placements, ...result.placements },
    }))
  }

  return {
    hydrated: false,
    unit: 'cm',
    wall: null,
    frames: [],
    placements: {},
    seed: 1,
    style: 'organic',
    blobUrls: {},
    minGapCm: DEFAULT_MIN_GAP_CM,

    hydrate: async () => {
      try {
        const snap = await loadSnapshot()
        if (snap) await adoptSnapshot(snap)
      } finally {
        set({ hydrated: true })
      }
    },

    setUnit: (unit) => set({ unit }),
    setMinGap: (cm) => set({ minGapCm: cm }),

    setWallImage: async (file) => {
      const [imageBlobId, imageSize] = await Promise.all([saveBlob(file), imageSizeOf(file)])
      const prev = get().wall
      // Only suggest an area for a first upload — on "replace photo" the user's
      // own rect is the more informed answer, and "Suggest area" can re-run it.
      const suggested = prev ? null : (await detectWallAreaFromBlob(file)).rect
      set({
        wall: {
          imageBlobId,
          imageSize,
          rect: prev?.rect ?? suggested ?? DEFAULT_WALL_RECT,
          realWidthCm: prev?.realWidthCm ?? 200,
          scaleMode: prev?.scaleMode ?? 'measured',
          reference: prev?.reference ?? null,
        },
      })
      gcBlobs()
    },

    setWallRect: (rect) => set((s) => (s.wall ? { wall: { ...s.wall, rect } } : {})),

    suggestWallRect: async () => {
      const wall = get().wall
      if (!wall) return false
      const blob = await getBlob(wall.imageBlobId)
      if (!blob) return false
      const { rect, detected } = await detectWallAreaFromBlob(blob)
      if (detected) get().setWallRect(rect)
      return detected
    },

    setRealWidthCm: (cm) => set((s) => (s.wall ? { wall: { ...s.wall, realWidthCm: cm } } : {})),

    setScaleMode: (mode) =>
      set((s) => {
        if (!s.wall) return {}
        // Entering reference mode for the first time seeds a default object (A4).
        const reference =
          mode === 'reference' && !s.wall.reference
            ? {
                presetId: 'a4',
                widthCm: referencePreset('a4').widthCm,
                heightCm: referencePreset('a4').heightCm,
                rect: makeReferenceRect(
                  s.wall,
                  referencePreset('a4').widthCm,
                  referencePreset('a4').heightCm,
                ),
              }
            : s.wall.reference
        return { wall: { ...s.wall, scaleMode: mode, reference } }
      }),

    setReferencePreset: (presetId) =>
      set((s) => {
        if (!s.wall) return {}
        const preset = referencePreset(presetId)
        // Custom keeps whatever dimensions were last entered.
        const widthCm =
          presetId === 'custom' ? (s.wall.reference?.widthCm ?? preset.widthCm) : preset.widthCm
        const heightCm =
          presetId === 'custom' ? (s.wall.reference?.heightCm ?? preset.heightCm) : preset.heightCm
        const rect = s.wall.reference
          ? reshapeRectToAspect(s.wall.reference.rect, widthCm / heightCm, s.wall.imageSize)
          : makeReferenceRect(s.wall, widthCm, heightCm)
        return { wall: { ...s.wall, reference: { presetId, widthCm, heightCm, rect } } }
      }),

    setReferenceSize: (size) =>
      set((s) =>
        s.wall?.reference
          ? {
              wall: {
                ...s.wall,
                reference: { ...s.wall.reference, widthCm: size.w, heightCm: size.h },
              },
            }
          : {},
      ),

    snapReferenceRect: () =>
      set((s) => {
        const ref = s.wall?.reference
        if (!s.wall || !ref) return {}
        const rect = reshapeRectToAspect(ref.rect, ref.widthCm / ref.heightCm, s.wall.imageSize)
        return { wall: { ...s.wall, reference: { ...ref, rect } } }
      }),

    setReferenceRect: (rect) =>
      set((s) =>
        s.wall?.reference ? { wall: { ...s.wall, reference: { ...s.wall.reference, rect } } } : {},
      ),

    rotateReference: () =>
      set((s) => {
        const ref = s.wall?.reference
        if (!s.wall || !ref) return {}
        const widthCm = ref.heightCm
        const heightCm = ref.widthCm
        const rect = reshapeRectToAspect(ref.rect, widthCm / heightCm, s.wall.imageSize)
        return { wall: { ...s.wall, reference: { ...ref, widthCm, heightCm, rect } } }
      }),

    addFrame: () => {
      const id = newId()
      const crop: Rect = { x: 0, y: 0, w: 1, h: 1 }
      const frame: FrameSpec = {
        id,
        name: `Frame ${get().frames.length + 1}`,
        frameBlobId: null,
        photoBlobId: null,
        frameImageSize: null,
        outerCm: { ...DEFAULT_OUTER_CM },
        crop,
        opening: insetRect(crop, 0.125),
        openingShape: 'rect',
        rotation: 0,
        photoRotation: 0,
        detectedAspectPx: null,
        compositeBlobId: null,
      }
      set((s) => ({ frames: [...s.frames, frame] }))
      return id
    },

    updateFrame: (id, patch) =>
      set((s) => ({
        frames: s.frames.map((f) => (f.id === id ? { ...f, ...patch } : f)),
      })),

    setFrameImage: async (id, file) => {
      const [blobId, imageSize] = await Promise.all([saveBlob(file), imageSizeOf(file)])
      const detection = await detectFromBlob(file)
      const f = get().frames.find((x) => x.id === id)
      if (!f) return
      const detectedAspectPx = detection.detected
        ? rectPixelAspect(detection.crop, imageSize)
        : null
      // The typed dimensions are ground truth — EXCEPT before the user has typed any,
      // when forcing the detected outline into the default 30×40 portrait box would
      // squash a landscape frame and make detection look broken. On an untouched
      // frame the detected shape wins instead, keeping the default's longer side.
      const outerCm =
        detectedAspectPx && isDefaultSize(f.outerCm)
          ? sizeForAspect(detectedAspectPx, f.rotation)
          : f.outerCm
      const crop = reshapeRectToAspect(
        detection.crop,
        cropTargetAspect(outerCm, f.rotation),
        imageSize,
      )
      get().updateFrame(id, {
        frameBlobId: blobId,
        frameImageSize: imageSize,
        outerCm,
        crop,
        opening: insetRect(crop, 0.125),
        detectedAspectPx,
      })
      await get().recompositeFrame(id)
      gcBlobs()
    },

    setFramePhoto: async (id, file) => {
      const blobId = await saveBlob(file)
      get().updateFrame(id, { photoBlobId: blobId })
      await get().recompositeFrame(id)
      gcBlobs()
    },

    setFrameDimensions: (id, outerCm) => get().updateFrame(id, { outerCm }),

    snapFrameCrop: (id) => {
      const f = get().frames.find((x) => x.id === id)
      if (!f) return
      get().updateFrame(id, { crop: snapCropToDimensions(f) })
    },

    setOpeningShape: async (id, shape) => {
      get().updateFrame(id, { openingShape: shape })
      await get().recompositeFrame(id)
    },

    rotateFrame: async (id) => {
      const f = get().frames.find((x) => x.id === id)
      if (!f) return
      get().updateFrame(id, {
        rotation: turnRotation(f.rotation),
        outerCm: { w: f.outerCm.h, h: f.outerCm.w },
      })
      await get().recompositeFrame(id)
    },

    rotateFramePhoto: async (id) => {
      const f = get().frames.find((x) => x.id === id)
      if (!f) return
      get().updateFrame(id, { photoRotation: turnRotation(f.photoRotation) })
      await get().recompositeFrame(id)
    },

    recompositeFrame: async (id) => {
      const f = get().frames.find((x) => x.id === id)
      if (!f?.frameBlobId) return
      const frameBlob = await getBlob(f.frameBlobId)
      if (!frameBlob) return
      const photoBlob = f.photoBlobId ? await getBlob(f.photoBlobId) : null
      const composite = await composeFrame(
        frameBlob,
        photoBlob ?? null,
        f.crop,
        f.opening,
        f.openingShape,
        f.rotation,
        f.photoRotation,
      )
      const compositeBlobId = await saveBlob(composite)
      get().updateFrame(id, { compositeBlobId })
      gcBlobs()
    },

    duplicateFrame: (id) => {
      const f = get().frames.find((x) => x.id === id)
      if (!f) return
      const copy: FrameSpec = { ...f, id: newId(), name: `${f.name} (copy)` }
      set((s) => ({ frames: [...s.frames, copy] }))
    },

    removeFrame: (id) => {
      set((s) => {
        const placements = { ...s.placements }
        delete placements[id]
        return { frames: s.frames.filter((f) => f.id !== id), placements }
      })
      gcBlobs()
    },

    setStyle: (style) => {
      set({ style })
      // Switching mechanisms re-lays-out everything in the new style.
      runArrange(get().seed, { onlyMissing: false, style })
    },

    shuffle: () => {
      const next = (Math.imul(get().seed, 1664525) + 1013904223) >>> 0 || 1
      runArrange(next, { onlyMissing: false, style: get().style })
    },

    // New frames slot in organically around whatever is already placed,
    // regardless of style — a full structured re-layout would destroy tweaks.
    arrangeMissing: () => runArrange(get().seed, { onlyMissing: true, style: 'organic' }),

    movePlacement: (frameId, p) => set((s) => ({ placements: { ...s.placements, [frameId]: p } })),

    exportProject: async () => {
      const snapshot = currentSnapshot()
      const blobs: Record<string, EncodedBlob> = {}
      await Promise.all(
        [...referencedBlobIds(snapshot)].map(async (id) => {
          const blob = await getBlob(id)
          if (blob) blobs[id] = await encodeBlob(blob)
        }),
      )
      const json = serializeProjectFile({
        format: PROJECT_FILE_FORMAT,
        version: PROJECT_FILE_VERSION,
        savedAt: new Date().toISOString(),
        snapshot,
        blobs,
      })
      return new Blob([json], { type: 'application/json' })
    },

    importProject: async (file) => {
      const parsed = parseProjectFile(await file.text())
      const missing = missingBlobIds(parsed)
      // Everything below this point mutates storage, so parsing and validation
      // happen first: a bad file leaves the current project untouched.
      for (const url of Object.values(get().blobUrls)) URL.revokeObjectURL(url)
      set({ blobUrls: {} })
      await clearAll()
      await Promise.all(
        Object.entries(parsed.blobs).map(([id, encoded]) => putBlob(id, decodeBlob(encoded))),
      )
      await adoptSnapshot(parsed.snapshot)
      return { missingImages: missing.length }
    },

    loadSampleProject: async () => {
      const assets = await buildSampleAssets()
      // Same teardown as a reset: the sample replaces the project wholesale.
      for (const url of Object.values(get().blobUrls)) URL.revokeObjectURL(url)
      await clearAll()
      set({ wall: null, frames: [], placements: {}, blobUrls: {}, seed: 1, style: 'organic' })

      const wallBlobId = await saveBlob(assets.wall.blob)
      set({ wall: { ...assets.wall.state, imageBlobId: wallBlobId } })

      for (const f of assets.frames) {
        const [frameBlobId, photoBlobId] = await Promise.all([
          saveBlob(f.frameBlob),
          f.photoBlob ? saveBlob(f.photoBlob) : Promise.resolve(null),
        ])
        const frame: FrameSpec = {
          ...f.spec,
          id: newId(),
          frameBlobId,
          photoBlobId,
          compositeBlobId: null,
        }
        set((s) => ({ frames: [...s.frames, frame] }))
        await get().recompositeFrame(frame.id)
      }
      runArrange(get().seed, { onlyMissing: false, style: 'organic' })
    },

    resetProject: async () => {
      for (const url of Object.values(get().blobUrls)) URL.revokeObjectURL(url)
      await clearAll()
      set({
        wall: null,
        frames: [],
        placements: {},
        seed: 1,
        style: 'organic',
        blobUrls: {},
        unit: get().unit,
      })
    },
  }
})

// Persist a debounced snapshot on every relevant change (post-hydration).
useAppStore.subscribe((s) => {
  if (!s.hydrated) return
  scheduleSaveSnapshot((): Snapshot => ({
    version: 1,
    unit: s.unit,
    wall: s.wall,
    frames: s.frames,
    placements: s.placements,
    seed: s.seed,
    style: s.style,
  }))
})
