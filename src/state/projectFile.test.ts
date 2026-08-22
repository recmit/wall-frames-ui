import { describe, expect, it } from 'vitest'
import {
  base64ToBytes,
  bytesToBase64,
  decodeBlob,
  encodeBlob,
  missingBlobIds,
  parseProjectFile,
  ProjectFileError,
  projectFileName,
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  serializeProjectFile,
  type ProjectFile,
} from './projectFile'
import type { Snapshot } from './persist'
import type { FrameSpec, WallState } from '../types'

const wall: WallState = {
  imageBlobId: 'wall-1',
  imageSize: { w: 1200, h: 900 },
  rect: { x: 0.1, y: 0.1, w: 0.8, h: 0.6 },
  realWidthCm: 200,
  scaleMode: 'measured',
  reference: null,
}

const frame: FrameSpec = {
  id: 'f1',
  name: 'Frame 1',
  frameBlobId: 'frame-1',
  photoBlobId: 'photo-1',
  frameImageSize: { w: 600, h: 800 },
  outerCm: { w: 30, h: 40 },
  crop: { x: 0, y: 0, w: 1, h: 1 },
  opening: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
  openingShape: 'rect',
  rotation: 0,
  photoRotation: 0,
  detectedAspectPx: null,
  compositeBlobId: 'composite-1',
}

const snapshot: Snapshot = {
  version: 1,
  unit: 'cm',
  wall,
  frames: [frame],
  placements: { f1: { x: 50, y: 40 } },
  seed: 7,
  style: 'organic',
}

function makeFile(overrides: Partial<ProjectFile> = {}): ProjectFile {
  return {
    format: PROJECT_FILE_FORMAT,
    version: PROJECT_FILE_VERSION,
    savedAt: '2026-08-04T00:00:00.000Z',
    snapshot,
    blobs: {},
    ...overrides,
  }
}

describe('base64', () => {
  it('round-trips arbitrary bytes', () => {
    const bytes = new Uint8Array(1000)
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37) % 256
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes)
  })

  it('round-trips data larger than one chunk', () => {
    const bytes = new Uint8Array(0x8000 * 2 + 123).fill(200)
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes)
  })

  it('round-trips empty data', () => {
    expect(base64ToBytes(bytesToBase64(new Uint8Array(0)))).toEqual(new Uint8Array(0))
  })
})

describe('blob encoding', () => {
  it('preserves bytes and mime type', async () => {
    const original = new Blob([new Uint8Array([1, 2, 3, 250, 255])], { type: 'image/png' })
    const restored = decodeBlob(await encodeBlob(original))
    expect(restored.type).toBe('image/png')
    expect(new Uint8Array(await restored.arrayBuffer())).toEqual(
      new Uint8Array(await original.arrayBuffer()),
    )
  })

  it('falls back to a generic type when the blob has none', async () => {
    expect((await encodeBlob(new Blob([new Uint8Array([1])]))).type).toBe(
      'application/octet-stream',
    )
  })
})

describe('parseProjectFile', () => {
  it('round-trips a project through serialization', () => {
    const parsed = parseProjectFile(serializeProjectFile(makeFile()))
    expect(parsed.snapshot).toEqual(snapshot)
    expect(parsed.version).toBe(PROJECT_FILE_VERSION)
  })

  it('keeps encoded images', async () => {
    const encoded = await encodeBlob(new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' }))
    const parsed = parseProjectFile(
      serializeProjectFile(makeFile({ blobs: { 'wall-1': encoded } })),
    )
    expect(parsed.blobs['wall-1']).toEqual(encoded)
  })

  it('rejects non-JSON', () => {
    expect(() => parseProjectFile('not json at all')).toThrow(ProjectFileError)
  })

  it('rejects JSON that is not a project file', () => {
    expect(() => parseProjectFile('{"hello":"world"}')).toThrow(ProjectFileError)
    expect(() => parseProjectFile('[1,2,3]')).toThrow(ProjectFileError)
  })

  it('rejects a file from a newer app version', () => {
    const raw = serializeProjectFile(makeFile({ version: PROJECT_FILE_VERSION + 1 }))
    expect(() => parseProjectFile(raw)).toThrow(/newer version/)
  })

  it('rejects a damaged snapshot', () => {
    const raw = JSON.stringify({ ...makeFile(), snapshot: { frames: 'nope' } })
    expect(() => parseProjectFile(raw)).toThrow(/damaged/)
  })

  it('rejects a damaged image entry', () => {
    const raw = JSON.stringify({ ...makeFile(), blobs: { 'wall-1': { type: 'image/png' } } })
    expect(() => parseProjectFile(raw)).toThrow(/damaged/)
  })

  it('tolerates unknown extra fields', () => {
    const raw = JSON.stringify({ ...makeFile(), somethingNew: 42 })
    expect(parseProjectFile(raw).snapshot).toEqual(snapshot)
  })
})

describe('missingBlobIds', () => {
  it('lists every referenced image the file does not carry', () => {
    expect(missingBlobIds(makeFile()).sort()).toEqual([
      'composite-1',
      'frame-1',
      'photo-1',
      'wall-1',
    ])
  })

  it('is empty when everything is present', () => {
    const blob = { type: 'image/png', data: '' }
    const blobs = {
      'wall-1': blob,
      'frame-1': blob,
      'photo-1': blob,
      'composite-1': blob,
    }
    expect(missingBlobIds(makeFile({ blobs }))).toEqual([])
  })

  it('ignores a project with no wall yet', () => {
    const empty: Snapshot = { ...snapshot, wall: null, frames: [] }
    expect(missingBlobIds(makeFile({ snapshot: empty }))).toEqual([])
  })
})

describe('projectFileName', () => {
  it('is dated and uses the project extension', () => {
    expect(projectFileName(new Date(2026, 7, 4))).toBe('wall-frames-2026-08-04.wallframes')
  })
})
