import { useState } from 'react'
import { useAppStore } from '../../state/store'
import { getBlob } from '../../state/persist'
import { detectFromBlob } from '../../extraction/detect'
import type { FrameSpec } from '../../types'
import { cmToUnit, unitToCm } from '../../utils/units'
import { ImageDrop } from '../common/ImageDrop'
import { RectOverlayEditor } from '../common/RectOverlayEditor'

interface Props {
  frame: FrameSpec
  onClose: () => void
}

export function FrameEditor({ frame, onClose }: Props) {
  const unit = useAppStore((s) => s.unit)
  const blobUrls = useAppStore((s) => s.blobUrls)
  const updateFrame = useAppStore((s) => s.updateFrame)
  const setFrameImage = useAppStore((s) => s.setFrameImage)
  const setFramePhoto = useAppStore((s) => s.setFramePhoto)
  const recompositeFrame = useAppStore((s) => s.recompositeFrame)
  const [activeRect, setActiveRect] = useState<'crop' | 'opening'>('crop')
  const [busy, setBusy] = useState(false)

  const frameUrl = frame.frameBlobId ? blobUrls[frame.frameBlobId] : null
  const photoUrl = frame.photoBlobId ? blobUrls[frame.photoBlobId] : null
  const compositeUrl = frame.compositeBlobId ? blobUrls[frame.compositeBlobId] : null

  const withBusy = (work: () => Promise<void>) => {
    setBusy(true)
    void work().finally(() => setBusy(false))
  }

  const redetect = () =>
    withBusy(async () => {
      if (!frame.frameBlobId) return
      const blob = await getBlob(frame.frameBlobId)
      if (!blob) return
      const d = await detectFromBlob(blob)
      updateFrame(frame.id, { crop: d.crop, opening: d.opening })
      await recompositeFrame(frame.id)
    })

  const dimensionInput = (axis: 'w' | 'h') => (
    <input
      type="number"
      min={1}
      step={unit === 'cm' ? 1 : 0.5}
      value={Math.round(cmToUnit(frame.outerCm[axis], unit) * 10) / 10}
      onChange={(e) => {
        const v = parseFloat(e.target.value)
        if (Number.isFinite(v) && v > 0) {
          updateFrame(frame.id, { outerCm: { ...frame.outerCm, [axis]: unitToCm(v, unit) } })
        }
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
                </div>
                <RectOverlayEditor
                  src={frameUrl}
                  rects={[
                    { id: 'crop', rect: frame.crop, color: 'var(--accent)', label: 'Frame edge' },
                    {
                      id: 'opening',
                      rect: frame.opening,
                      color: 'var(--accent-2)',
                      label: 'Opening',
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
                  Blue = the frame's outer edge (your dimensions apply to this). Amber = where your
                  photo goes.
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

            <div className="field">
              <span>Photo inside the frame</span>
              {photoUrl && <img className="thumb" src={photoUrl} alt="Photo" />}
              <ImageDrop
                compact
                label={photoUrl ? 'Replace photo' : 'Upload the photo to frame'}
                onFile={(f) => withBusy(() => setFramePhoto(frame.id, f))}
              />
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
