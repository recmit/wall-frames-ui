import type { FrameSpec } from '../types'
import type { Snapshot } from './persist'

/**
 * A whole project in one file: the JSON snapshot plus every image it references,
 * base64-encoded. This is the app's only export/import path — it lets a project
 * survive a cleared browser, move between machines, and be mailed to someone else.
 *
 * Keep it self-contained and forward-compatible: readers must tolerate unknown
 * extra fields, and `snapshot` goes through the same normalizers as an IndexedDB
 * snapshot, so fields added later default in rather than breaking old files.
 */
export const PROJECT_FILE_FORMAT = 'wall-frames-project'
export const PROJECT_FILE_VERSION = 1
export const PROJECT_FILE_EXT = '.wallframes'

export interface EncodedBlob {
  type: string
  /** Base64 of the blob's bytes. */
  data: string
}

export interface ProjectFile {
  format: typeof PROJECT_FILE_FORMAT
  version: number
  savedAt: string
  snapshot: Snapshot
  blobs: Record<string, EncodedBlob>
}

/* ------------------------------- base64 ---------------------------------- */

// Chunked so a multi-megabyte photo doesn't blow the argument limit of `apply`.
const CHUNK = 0x8000

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/* ----------------------------- encode/decode ------------------------------ */

export async function encodeBlob(blob: Blob): Promise<EncodedBlob> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { type: blob.type || 'application/octet-stream', data: bytesToBase64(bytes) }
}

export function decodeBlob(encoded: EncodedBlob): Blob {
  const bytes = base64ToBytes(encoded.data)
  return new Blob([bytes], { type: encoded.type })
}

export function serializeProjectFile(file: ProjectFile): string {
  return JSON.stringify(file)
}

/** A friendly, filesystem-safe name for a saved project. */
export function projectFileName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `wall-frames-${stamp}${PROJECT_FILE_EXT}`
}

/* -------------------------------- parsing --------------------------------- */

export class ProjectFileError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Parse and validate a project file. Throws `ProjectFileError` with a message
 * meant to be shown to the user — this is the one place where a non-technical
 * person can hand the app an arbitrary file.
 */
export function parseProjectFile(text: string): ProjectFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new ProjectFileError("That doesn't look like a Wall Frames project file.")
  }
  if (!isRecord(raw) || raw.format !== PROJECT_FILE_FORMAT) {
    throw new ProjectFileError("That doesn't look like a Wall Frames project file.")
  }
  if (typeof raw.version !== 'number' || raw.version > PROJECT_FILE_VERSION) {
    throw new ProjectFileError(
      'This project was saved by a newer version of Wall Frames. Update the app and try again.',
    )
  }
  const snapshot = raw.snapshot
  if (!isRecord(snapshot) || !Array.isArray(snapshot.frames) || !isRecord(snapshot.placements)) {
    throw new ProjectFileError('This project file is damaged — the project data is missing.')
  }
  const blobs = isRecord(raw.blobs) ? raw.blobs : {}
  for (const [id, value] of Object.entries(blobs)) {
    if (!isRecord(value) || typeof value.data !== 'string' || typeof value.type !== 'string') {
      throw new ProjectFileError(`This project file is damaged — image "${id}" could not be read.`)
    }
  }
  return {
    format: PROJECT_FILE_FORMAT,
    version: raw.version,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '',
    snapshot: snapshot as unknown as Snapshot,
    blobs: blobs as Record<string, EncodedBlob>,
  }
}

/**
 * Blob ids the snapshot needs but the file doesn't carry. A project with missing
 * images still opens (better than refusing); the caller warns about what's gone.
 */
export function missingBlobIds(file: ProjectFile): string[] {
  const needed = new Set<string>()
  if (file.snapshot.wall) needed.add(file.snapshot.wall.imageBlobId)
  for (const f of file.snapshot.frames as FrameSpec[]) {
    for (const id of [f.frameBlobId, f.photoBlobId, f.compositeBlobId]) {
      if (id) needed.add(id)
    }
  }
  return [...needed].filter((id) => !(id in file.blobs))
}
