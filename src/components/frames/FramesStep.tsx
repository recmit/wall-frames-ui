import { useState } from 'react'
import { isFrameReady, useAppStore } from '../../state/store'
import { formatSize } from '../../utils/units'
import { FrameEditor } from './FrameEditor'

interface Props {
  /** Present once at least one frame is ready, so a Continue button can advance the wizard. */
  onContinue?: () => void
}

export function FramesStep({ onContinue }: Props) {
  const frames = useAppStore((s) => s.frames)
  const unit = useAppStore((s) => s.unit)
  const blobUrls = useAppStore((s) => s.blobUrls)
  const addFrame = useAppStore((s) => s.addFrame)
  const duplicateFrame = useAppStore((s) => s.duplicateFrame)
  const removeFrame = useAppStore((s) => s.removeFrame)
  const [editingId, setEditingId] = useState<string | null>(null)

  const editing = frames.find((f) => f.id === editingId)

  return (
    <section className="step-panel">
      <h2>2. Your frames</h2>
      <p className="muted">
        Add each frame you plan to hang: its product photo (the straight-on shot from the listing),
        its real outer dimensions, and the photo you'll put inside.
      </p>

      <div className="frame-grid">
        {frames.map((f) => {
          const previewId = f.compositeBlobId ?? f.frameBlobId
          const url = previewId ? blobUrls[previewId] : null
          return (
            <div key={f.id} className={`frame-card ${isFrameReady(f) ? '' : 'incomplete'}`}>
              <button className="frame-card-preview" onClick={() => setEditingId(f.id)}>
                {url ? <img src={url} alt={f.name} /> : <span className="muted">No image yet</span>}
              </button>
              <div className="frame-card-info">
                <strong>{f.name}</strong>
                <span className="muted small">{formatSize(f.outerCm.w, f.outerCm.h, unit)}</span>
                {!isFrameReady(f) && <span className="badge-warn">needs frame photo</span>}
              </div>
              <div className="frame-card-actions">
                <button className="btn btn-small" onClick={() => setEditingId(f.id)}>
                  Edit
                </button>
                <button className="btn btn-small" onClick={() => duplicateFrame(f.id)}>
                  Duplicate
                </button>
                <button className="btn btn-small btn-danger" onClick={() => removeFrame(f.id)}>
                  Remove
                </button>
              </div>
            </div>
          )
        })}

        <button className="frame-card add-frame" onClick={() => setEditingId(addFrame())}>
          + Add frame
        </button>
      </div>

      {onContinue && (
        <button className="btn btn-primary" onClick={onContinue}>
          Continue to arrange →
        </button>
      )}

      {editing && <FrameEditor frame={editing} onClose={() => setEditingId(null)} />}
    </section>
  )
}
