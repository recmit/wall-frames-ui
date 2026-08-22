import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import { getBlob } from '../../state/persist'
import { detectFromBlob } from '../../extraction/detect'
import type { FrameSpec, OpeningShape, Size } from '../../types'
import {
  cropTargetAspect,
  insetRect,
  rectPixelAspect,
  reshapeRectToAspect,
} from '../../utils/geometry'
import { cmToUnit, formatSize, unitToCm } from '../../utils/units'
import { ImageDrop } from '../common/ImageDrop'
import { NumberField } from '../common/NumberField'
import { RectOverlayEditor } from '../common/RectOverlayEditor'

interface Props {
  frame: FrameSpec
  onClose: () => void
}

const SHAPES: Array<{ id: OpeningShape; label: string }> = [
  { id: 'rect', label: 'Rectangle' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'oval', label: 'Oval' },
  { id: 'arch', label: 'Arch' },
]

/** Warn when the detected frame outline disagrees with the typed dimensions. */
const MISMATCH_THRESHOLD = 0.1

export function FrameEditor({ frame, onClose }: Props) {
  const unit = useAppStore((s) => s.unit)
  const blobUrls = useAppStore((s) => s.blobUrls)
  const updateFrame = useAppStore((s) => s.updateFrame)
  const setFrameImage = useAppStore((s) => s.setFrameImage)
  const setFramePhoto = useAppStore((s) => s.setFramePhoto)
  const setFrameDimensions = useAppStore((s) => s.setFrameDimensions)
  const snapFrameCrop = useAppStore((s) => s.snapFrameCrop)
  const setOpeningShape = useAppStore((s) => s.setOpeningShape)
  const rotateFrame = useAppStore((s) => s.rotateFrame)
  const rotateFramePhoto = useAppStore((s) => s.rotateFramePhoto)
  const recompositeFrame = useAppStore((s) => s.recompositeFrame)
  const [activeRect, setActiveRect] = useState<'crop' | 'opening'>('crop')
  const [busy, setBusy] = useState(false)
  const recompositeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const frameUrl = frame.frameBlobId ? blobUrls[frame.frameBlobId] : null
  const photoUrl = frame.photoBlobId ? blobUrls[frame.photoBlobId] : null
  const compositeUrl = frame.compositeBlobId ? blobUrls[frame.compositeBlobId] : null

  const withBusy = (work: () => Promise<void>) => {
    setBusy(true)
    void work().finally(() => setBusy(false))
  }

  // Dimensions settle → crop snaps to the new aspect → composite re-renders.
  const scheduleSnapAndRecomposite = () => {
    clearTimeout(recompositeTimer.current)
    recompositeTimer.current = setTimeout(() => {
      snapFrameCrop(frame.id)
      withBusy(() => recompositeFrame(frame.id))
    }, 400)
  }
  useEffect(() => () => clearTimeout(recompositeTimer.current), [])

  const redetect = () =>
    withBusy(async () => {
      if (!frame.frameBlobId || !frame.frameImageSize) return
      const blob = await getBlob(frame.frameBlobId)
      if (!blob) return
      const d = await detectFromBlob(blob)
      const crop = reshapeRectToAspect(
        d.crop,
        cropTargetAspect(frame.outerCm, frame.rotation),
        frame.frameImageSize,
      )
      updateFrame(frame.id, {
        crop,
        opening: insetRect(crop, 0.125),
        detectedAspectPx: d.detected ? rectPixelAspect(d.crop, frame.frameImageSize) : null,
      })
      await recompositeFrame(frame.id)
    })

  // Aspect the crop must have in the product image — flipped when the frame is
  // hung a quarter turn round, since the photo itself is not rotated here.
  const targetAspect = cropTargetAspect(frame.outerCm, frame.rotation)
  const mismatch = frame.detectedAspectPx ? Math.abs(targetAspect / frame.detectedAspectPx - 1) : 0
  const isTurned = frame.rotation % 180 !== 0
  // The typed size as it appears in the product photo (swapped when hung turned).
  const shotCm = isTurned ? { w: frame.outerCm.h, h: frame.outerCm.w } : frame.outerCm

  const dimensionInput = (axis: keyof Size) => (
    <NumberField
      min={1}
      step={unit === 'cm' ? 1 : 0.5}
      value={Math.round(cmToUnit(frame.outerCm[axis], unit) * 10) / 10}
      onCommit={(v) => {
        setFrameDimensions(frame.id, { ...frame.outerCm, [axis]: unitToCm(v, unit) })
        scheduleSnapAndRecomposite()
      }}
    />
  )

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal frame-editor" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <input
            className="frame-name-input"
            value={frame.name}
            onChange={(e) => updateFrame(frame.id, { name: e.target.value })}
          />
          <button className="btn" onClick={onClose}>
            Done
          </button>
        </div>

        {mismatch > MISMATCH_THRESHOLD && (
          <div className="banner-warn">
            The frame detected in this photo is about {Math.round(mismatch * 100)}% off the{' '}
            {formatSize(shotCm.w, shotCm.h, unit)} shape you entered. If those dimensions are right,
            make sure this is the straight-on product photo; otherwise, correct the width/height.
            (The photo won't be distorted either way — the outline below follows your dimensions.)
          </div>
        )}

        <div className="frame-editor-body">
          <div className="frame-editor-left">
            {!frameUrl ? (
              <ImageDrop
                label="Drop the frame's product photo here"
                hint="Use the straight-on (front-facing) image, e.g. the main Amazon photo"
                onFile={(f) => withBusy(() => setFrameImage(frame.id, f))}
              />
            ) : (
              <>
                <div className="rect-toggle">
                  <button
                    className={`chip ${activeRect === 'crop' ? 'chip-active' : ''}`}
                    onClick={() => setActiveRect('crop')}
                  >
                    Frame edge
                  </button>
                  <button
                    className={`chip ${activeRect === 'opening' ? 'chip-active' : ''}`}
                    onClick={() => setActiveRect('opening')}
                  >
                    Photo opening
                  </button>
                  <button className="btn btn-small" onClick={redetect} disabled={busy}>
                    Re-detect
                  </button>
                  <button
                    className="btn btn-small"
                    title="Hang this frame a quarter turn round (swaps width and height)"
                    onClick={() => withBusy(() => rotateFrame(frame.id))}
                    disabled={busy}
                  >
                    ⟳ Rotate frame
                  </button>
                </div>
                <RectOverlayEditor
                  src={frameUrl}
                  rects={[
                    {
                      id: 'crop',
                      rect: frame.crop,
                      color: 'var(--accent)',
                      label: 'Frame edge',
                      aspectPx: targetAspect,
                    },
                    {
                      id: 'opening',
                      rect: frame.opening,
                      color: 'var(--accent-2)',
                      label: 'Opening',
                      shape: frame.openingShape,
                    },
                  ]}
                  activeId={activeRect}
                  onActivate={(id) => setActiveRect(id as 'crop' | 'opening')}
                  onChange={(id, rect) =>
                    updateFrame(frame.id, id === 'crop' ? { crop: rect } : { opening: rect })
                  }
                  onCommit={() => withBusy(() => recompositeFrame(frame.id))}
                />
                <p className="muted small">
                  Blue = the frame's outer edge; it stays in the shape of your dimensions. Amber =
                  where your photo goes.
                  {isTurned && ' This frame hangs turned, so the preview is rotated.'}
                </p>
                <ImageDrop
                  compact
                  label="Replace frame photo"
                  onFile={(f) => withBusy(() => setFrameImage(frame.id, f))}
                />
              </>
            )}
          </div>

          <div className="frame-editor-right">
            <div className="field-row">
              <label className="field">
                <span>Width ({unit})</span>
                {dimensionInput('w')}
              </label>
              <label className="field">
                <span>Height ({unit})</span>
                {dimensionInput('h')}
              </label>
            </div>

            {frameUrl && (
              <div className="field">
                <span>Opening shape</span>
                <div className="rect-toggle">
                  {SHAPES.map((s) => (
                    <button
                      key={s.id}
                      className={`chip ${frame.openingShape === s.id ? 'chip-active' : ''}`}
                      onClick={() => withBusy(() => setOpeningShape(frame.id, s.id))}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="field">
              <span>Photo inside the frame</span>
              {photoUrl && <img className="thumb" src={photoUrl} alt="Photo" />}
              <ImageDrop
                compact
                label={photoUrl ? 'Replace photo' : 'Upload the photo to frame'}
                onFile={(f) => withBusy(() => setFramePhoto(frame.id, f))}
              />
              {photoUrl && (
                <button
                  className="btn btn-small"
                  onClick={() => withBusy(() => rotateFramePhoto(frame.id))}
                  disabled={busy}
                >
                  ⟳ Rotate photo
                </button>
              )}
            </div>

            <div className="field">
              <span>Preview {busy && '(rendering…)'}</span>
              {compositeUrl ? (
                <img className="composite-preview" src={compositeUrl} alt="Framed preview" />
              ) : (
                <div className="muted small">Upload a frame photo to see the preview.</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
