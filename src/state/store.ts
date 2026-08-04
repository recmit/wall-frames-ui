import { create } from 'zustand'
import type {
  FrameSpec,
  OpeningShape,
  Placement,
  Rect,
  ScaleMode,
  Size,
  Unit,
  WallState,
} from '../types'
import { arrange, type ArrangeStyle } from '../layout/arrange'
import { composeFrame } from '../compositing/composeFrame'
import { detectFromBlob } from '../extraction/detect'
import {
  clampFractionRect,
  insetRect,
  rectPixelAspect,
  reshapeRectToAspect,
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
  fits: boolean
  style: ArrangeStyle
  /** blobId → object URL for anything renderable this session. */
  blobUrls: Record<string, string>
  minGapCm: number

  hydrate: () => Promise<void>
  setUnit: (unit: Unit) => void
  setMinGap: (cm: number) => void

  setWallImage: (file: Blob) => Promise<void>
  setWallRect: (rect: Rect) => void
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

/** A frame is ready to hang once it has an image and a rendered composite. */
export function isFrameReady(f: FrameSpec): boolean {
  return f.frameBlobId !== null && f.compositeBlobId !== null
}

/** Crop aspect must follow the typed dimensions (see FrameSpec invariant). */
function snapCropToDimensions(f: FrameSpec): Rect {
  if (!f.frameImageSize) return f.crop
  return reshapeRectToAspect(f.crop, f.outerCm.w / f.outerCm.h, f.frameImageSize)
}

/** Fill in fields added after a snapshot was written. */
function normalizeFrame(f: FrameSpec): FrameSpec {
  return {
    ...f,
    frameImageSize: f.frameImageSize ?? null,
    openingShape: f.openingShape ?? 'rect',
    detectedAspectPx: f.detectedAspectPx ?? null,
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
      fits: result.fits,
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
    fits: true,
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
      set({
        wall: {
          imageBlobId,
          imageSize,
          rect: prev?.rect ?? { x: 0.15, y: 0.15, w: 0.7, h: 0.55 },
          realWidthCm: prev?.realWidthCm ?? 200,
          scaleMode: prev?.scaleMode ?? 'measured',
          reference: prev?.reference ?? null,
        },
      })
      gcBlobs()
    },

    setWallRect: (rect) => set((s) => (s.wall ? { wall: { ...s.wall, rect } } : {})),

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
        outerCm: { w: 30, h: 40 },
        crop,
        opening: insetRect(crop, 0.125),
        openingShape: 'rect',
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
      const targetAspect = f.outerCm.w / f.outerCm.h
      const crop = reshapeRectToAspect(detection.crop, targetAspect, imageSize)
      get().updateFrame(id, {
        frameBlobId: blobId,
        frameImageSize: imageSize,
        crop,
        opening: insetRect(crop, 0.125),
        detectedAspectPx: detection.detected ? rectPixelAspect(detection.crop, imageSize) : null,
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

    resetProject: async () => {
      for (const url of Object.values(get().blobUrls)) URL.revokeObjectURL(url)
      await clearAll()
      set({
        wall: null,
        frames: [],
        placements: {},
        seed: 1,
        fits: true,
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
