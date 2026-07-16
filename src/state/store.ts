import { create } from 'zustand'
import type { FrameSpec, Placement, Rect, Unit, WallState } from '../types'
import { arrange } from '../layout/arrange'
import { composeFrame } from '../compositing/composeFrame'
import { detectFromBlob } from '../extraction/detect'
import { insetRect, wallRealSizeCm } from '../utils/geometry'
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

export const DEFAULT_MIN_GAP_CM = 5

interface AppStore {
  hydrated: boolean
  unit: Unit
  wall: WallState | null
  frames: FrameSpec[]
  placements: Record<string, Placement>
  seed: number
  fits: boolean
  /** blobId → object URL for anything renderable this session. */
  blobUrls: Record<string, string>
  minGapCm: number

  hydrate: () => Promise<void>
  setUnit: (unit: Unit) => void
  setMinGap: (cm: number) => void

  setWallImage: (file: Blob) => Promise<void>
  setWallRect: (rect: Rect) => void
  setRealWidthCm: (cm: number) => void

  addFrame: () => string
  updateFrame: (id: string, patch: Partial<FrameSpec>) => void
  setFrameImage: (id: string, file: Blob) => Promise<void>
  setFramePhoto: (id: string, file: Blob) => Promise<void>
  recompositeFrame: (id: string) => Promise<void>
  duplicateFrame: (id: string) => void
  removeFrame: (id: string) => void

  shuffle: () => void
  arrangeMissing: () => void
  movePlacement: (frameId: string, p: Placement) => void

  resetProject: () => Promise<void>
}

function newId(): string {
  return crypto.randomUUID()
}

async function imageSizeOf(blob: Blob): Promise<{ w: number; h: number }> {
  const bmp = await createImageBitmap(blob)
  const size = { w: bmp.width, h: bmp.height }
  bmp.close()
  return size
}

/** A frame is ready to hang once it has an image and a rendered composite. */
export function isFrameReady(f: FrameSpec): boolean {
  return f.frameBlobId !== null && f.compositeBlobId !== null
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

  function runArrange(seed: number, onlyMissing: boolean) {
    const s = get()
    if (!s.wall) return
    const wallSize = wallRealSizeCm(s.wall)
    const ready = s.frames.filter(isFrameReady)
    const toPlace = onlyMissing ? ready.filter((f) => !s.placements[f.id]) : ready
    if (toPlace.length === 0) return
    const fixed = onlyMissing
      ? ready
          .filter((f) => s.placements[f.id])
          .map((f) => ({ ...s.placements[f.id], w: f.outerCm.w, h: f.outerCm.h }))
      : []
    const result = arrange(
      toPlace.map((f) => ({ id: f.id, w: f.outerCm.w, h: f.outerCm.h })),
      wallSize.w,
      wallSize.h,
      { seed, minGap: s.minGapCm, fixed },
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
    blobUrls: {},
    minGapCm: DEFAULT_MIN_GAP_CM,

    hydrate: async () => {
      try {
        const snap = await loadSnapshot()
        if (snap) {
          const blobUrls: Record<string, string> = {}
          const ids = referencedBlobIds(snap)
          await Promise.all(
            [...ids].map(async (id) => {
              const blob = await getBlob(id)
              if (blob) blobUrls[id] = URL.createObjectURL(blob)
            }),
          )
          set({
            unit: snap.unit,
            wall: snap.wall,
            frames: snap.frames,
            placements: snap.placements,
            seed: snap.seed,
            blobUrls,
          })
        }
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
        },
      })
      gcBlobs()
    },

    setWallRect: (rect) => set((s) => (s.wall ? { wall: { ...s.wall, rect } } : {})),

    setRealWidthCm: (cm) => set((s) => (s.wall ? { wall: { ...s.wall, realWidthCm: cm } } : {})),

    addFrame: () => {
      const id = newId()
      const crop: Rect = { x: 0, y: 0, w: 1, h: 1 }
      const frame: FrameSpec = {
        id,
        name: `Frame ${get().frames.length + 1}`,
        frameBlobId: null,
        photoBlobId: null,
        outerCm: { w: 30, h: 40 },
        crop,
        opening: insetRect(crop, 0.125),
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
      const blobId = await saveBlob(file)
      const detection = await detectFromBlob(file)
      get().updateFrame(id, {
        frameBlobId: blobId,
        crop: detection.crop,
        opening: detection.opening,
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

    recompositeFrame: async (id) => {
      const f = get().frames.find((x) => x.id === id)
      if (!f?.frameBlobId) return
      const frameBlob = await getBlob(f.frameBlobId)
      if (!frameBlob) return
      const photoBlob = f.photoBlobId ? await getBlob(f.photoBlobId) : null
      const composite = await composeFrame(frameBlob, photoBlob ?? null, f.crop, f.opening)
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

    shuffle: () => {
      const next = (Math.imul(get().seed, 1664525) + 1013904223) >>> 0 || 1
      runArrange(next, false)
    },

    arrangeMissing: () => runArrange(get().seed, true),

    movePlacement: (frameId, p) => set((s) => ({ placements: { ...s.placements, [frameId]: p } })),

    resetProject: async () => {
      for (const url of Object.values(get().blobUrls)) URL.revokeObjectURL(url)
      await clearAll()
      set({
        wall: null,
        frames: [],
        placements: {},
        seed: 1,
        fits: true,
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
  }))
})
