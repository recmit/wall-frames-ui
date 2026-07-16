import { useAppStore } from '../../state/store'
import { wallRealSizeCm } from '../../utils/geometry'
import { cmToUnit, formatLength, unitToCm } from '../../utils/units'
import { ImageDrop } from '../common/ImageDrop'
import { RectOverlayEditor } from '../common/RectOverlayEditor'

export function WallStep() {
  const wall = useAppStore((s) => s.wall)
  const unit = useAppStore((s) => s.unit)
  const blobUrls = useAppStore((s) => s.blobUrls)
  const setWallImage = useAppStore((s) => s.setWallImage)
  const setWallRect = useAppStore((s) => s.setWallRect)
  const setRealWidthCm = useAppStore((s) => s.setRealWidthCm)

  if (!wall) {
    return (
      <section className="step-panel">
        <h2>1. Your wall</h2>
        <p className="muted">
          Take a photo of the wall straight-on (not at an angle) and upload it here.
        </p>
        <ImageDrop
          label="Drop a photo of your wall here, or click to browse"
          hint="JPG/PNG — a straight-on shot gives accurate measurements"
          onFile={(f) => void setWallImage(f)}
        />
      </section>
    )
  }

  const url = blobUrls[wall.imageBlobId]
  const realSize = wallRealSizeCm(wall)

  return (
    <section className="step-panel">
      <h2>1. Your wall</h2>
      <p className="muted">
        Drag the rectangle over the area where the frames should hang, then enter its real width.
        The height is derived from the photo, assuming a straight-on shot.
      </p>
      <div className="wall-layout">
        <div className="wall-image">
          {url && (
            <RectOverlayEditor
              src={url}
              rects={[
                { id: 'area', rect: wall.rect, color: 'var(--accent)', label: 'Hanging area' },
              ]}
              activeId="area"
              onChange={(_, rect) => setWallRect(rect)}
            />
          )}
        </div>
        <div className="side-form">
          <label className="field">
            <span>Width of the selected area ({unit})</span>
            <input
              type="number"
              min={1}
              step={unit === 'cm' ? 1 : 0.5}
              value={Math.round(cmToUnit(wall.realWidthCm, unit) * 10) / 10}
              onChange={(e) => {
                const v = parseFloat(e.target.value)
                if (Number.isFinite(v) && v > 0) setRealWidthCm(unitToCm(v, unit))
              }}
            />
          </label>
          <div className="field">
            <span>Derived height</span>
            <div className="derived-value">{formatLength(realSize.h, unit)}</div>
          </div>
          <ImageDrop compact label="Replace wall photo" onFile={(f) => void setWallImage(f)} />
        </div>
      </div>
    </section>
  )
}
