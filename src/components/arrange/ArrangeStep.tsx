import { useEffect, useRef, useState } from 'react'
import type { ArrangeStyle } from '../../layout/arrange'
import { isFrameReady, useAppStore } from '../../state/store'
import { wallRealSizeCm } from '../../utils/geometry'
import { cmToUnit, formatLength, unitToCm } from '../../utils/units'
import { DraggableFrame } from './DraggableFrame'
import { MeasurementsPanel } from './MeasurementsPanel'

const STYLES: Array<{ id: ArrangeStyle; label: string; hint: string }> = [
  { id: 'organic', label: 'Organic', hint: 'Compact cluster with even gaps' },
  { id: 'rows', label: 'Rows', hint: 'Gallery rows, centers aligned per row' },
  { id: 'eyeline', label: 'Eye-line', hint: 'One horizontal line across the area' },
]

export function ArrangeStep() {
  const wall = useAppStore((s) => s.wall)
  const frames = useAppStore((s) => s.frames)
  const placements = useAppStore((s) => s.placements)
  const blobUrls = useAppStore((s) => s.blobUrls)
  const fits = useAppStore((s) => s.fits)
  const unit = useAppStore((s) => s.unit)
  const minGapCm = useAppStore((s) => s.minGapCm)
  const setMinGap = useAppStore((s) => s.setMinGap)
  const style = useAppStore((s) => s.style)
  const setStyle = useAppStore((s) => s.setStyle)
  const shuffle = useAppStore((s) => s.shuffle)
  const arrangeMissing = useAppStore((s) => s.arrangeMissing)
  const movePlacement = useAppStore((s) => s.movePlacement)

  const imgWrapRef = useRef<HTMLDivElement>(null)
  const [displayW, setDisplayW] = useState(0)

  const ready = frames.filter(isFrameReady)
  const hasUnplaced = ready.some((f) => !placements[f.id])

  // Place any frames that don't have a position yet (existing ones stay put).
  useEffect(() => {
    if (wall && hasUnplaced) arrangeMissing()
  }, [wall, hasUnplaced, arrangeMissing])

  // Track the rendered width of the wall image so cm → screen px stays accurate.
  useEffect(() => {
    const el = imgWrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setDisplayW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [wall])

  if (!wall) return null
  const wallUrl = blobUrls[wall.imageBlobId]
  const wallSize = wallRealSizeCm(wall)

  // Displayed image dimensions (image rendered at 100% container width).
  const imgW = displayW
  const imgH = wall.imageSize.w > 0 ? (wall.imageSize.h / wall.imageSize.w) * imgW : 0
  const rectPx = {
    left: wall.rect.x * imgW,
    top: wall.rect.y * imgH,
    width: wall.rect.w * imgW,
    height: wall.rect.h * imgH,
  }
  const scale = wallSize.w > 0 ? rectPx.width / wallSize.w : 0

  return (
    <section className="step-panel">
      <div className="arrange-toolbar">
        <h2>3. Arrange</h2>
        <div className="rect-toggle">
          {STYLES.map((s) => (
            <button
              key={s.id}
              className={`chip ${style === s.id ? 'chip-active' : ''}`}
              title={s.hint}
              onClick={() => setStyle(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <label className="field-inline">
          <span>Min spacing: {formatLength(minGapCm, unit, 1)}</span>
          <input
            type="range"
            min={unit === 'cm' ? 2 : 1}
            max={unit === 'cm' ? 15 : 6}
            step={unit === 'cm' ? 1 : 0.5}
            value={Math.round(cmToUnit(minGapCm, unit) * 10) / 10}
            onChange={(e) => setMinGap(unitToCm(parseFloat(e.target.value), unit))}
          />
        </label>
        <button className="btn btn-primary" onClick={shuffle}>
          🎲 New arrangement
        </button>
      </div>
      <p className="muted">
        Pick a style, then hit "New arrangement" for fresh takes on it — or drag frames to
        fine-tune. Switching style re-arranges everything.
      </p>

      {!fits && (
        <div className="banner-warn">
          These frames don't comfortably fit the selected area with the current spacing — expect
          overlaps. Try a bigger area, fewer/smaller frames, or less spacing.
        </div>
      )}

      <div className="arrange-wall" ref={imgWrapRef}>
        {wallUrl && <img src={wallUrl} alt="Wall" draggable={false} />}
        {imgW > 0 && (
          <div className="arrange-area" style={rectPx}>
            {ready.map((f) => {
              const p = placements[f.id]
              const url = f.compositeBlobId ? blobUrls[f.compositeBlobId] : null
              if (!p || !url) return null
              return (
                <DraggableFrame
                  key={f.id}
                  frame={f}
                  placement={p}
                  url={url}
                  scale={scale}
                  wallSizeCm={wallSize}
                  onMove={(np) => movePlacement(f.id, np)}
                />
              )
            })}
          </div>
        )}
      </div>

      <MeasurementsPanel />
    </section>
  )
}
