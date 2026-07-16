import { createStore, del, get, set, clear } from 'idb-keyval'
import type { ArrangeStyle } from '../layout/arrange'
import type { FrameSpec, Placement, Unit, WallState } from '../types'

/**
 * Everything except blobs, saved as one JSON-serializable snapshot.
 * New optional fields default on load (see store.hydrate) rather than bumping
 * the version, so older snapshots keep working.
 */
export interface Snapshot {
  version: 1
  unit: Unit
  wall: WallState | null
  frames: FrameSpec[]
  placements: Record<string, Placement>
  seed: number
  style?: ArrangeStyle
}

// idb-keyval supports exactly one object store per database, so blobs and the
// state snapshot each get their own database.
const blobStore = createStore('wall-frames-blobs', 'blobs')
const stateStore = createStore('wall-frames-state', 'state')
const SNAPSHOT_KEY = 'snapshot'

export async function putBlob(id: string, blob: Blob): Promise<void> {
  await set(id, blob, blobStore)
}

export async function getBlob(id: string): Promise<Blob | undefined> {
  return get<Blob>(id, blobStore)
}

export async function deleteBlob(id: string): Promise<void> {
  await del(id, blobStore)
}

export async function loadSnapshot(): Promise<Snapshot | undefined> {
  return get<Snapshot>(SNAPSHOT_KEY, stateStore)
}

let saveTimer: ReturnType<typeof setTimeout> | undefined

/** Debounced snapshot save — cheap to call on every state change. */
export function scheduleSaveSnapshot(make: () => Snapshot, delayMs = 400): void {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    void set(SNAPSHOT_KEY, make(), stateStore)
  }, delayMs)
}

export async function clearAll(): Promise<void> {
  clearTimeout(saveTimer)
  await Promise.all([clear(blobStore), clear(stateStore)])
}

/** All blob ids a snapshot references — used to garbage-collect orphans. */
export function referencedBlobIds(s: { wall: WallState | null; frames: FrameSpec[] }): Set<string> {
  const ids = new Set<string>()
  if (s.wall) ids.add(s.wall.imageBlobId)
  for (const f of s.frames) {
    if (f.frameBlobId) ids.add(f.frameBlobId)
    if (f.photoBlobId) ids.add(f.photoBlobId)
    if (f.compositeBlobId) ids.add(f.compositeBlobId)
  }
  return ids
}
