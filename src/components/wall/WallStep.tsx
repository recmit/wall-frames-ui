import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import { referenceAccuracy, wallRealSizeCm } from '../../utils/geometry'
import { REFERENCE_PRESETS } from '../../utils/referenceObjects'
import { cmToUnit, formatLength, formatSize, unitToCm } from '../../utils/units'
import { ImageDrop } from '../common/ImageDrop'
import { NumberField } from '../common/NumberField'
import { OnboardingInfo } from '../common/OnboardingInfo'
import { RectOverlayEditor } from '../common/RectOverlayEditor'

/** Above this relative scale error the object is too small in the photo to trust. */
const ACCURACY_WARN_FRACTION = 0.04

const ONBOARDING_DISMISSED_KEY = 'wf-onboarding-dismissed'

function OnboardingNote() {
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(ONBOARDING_DISMISSED_KEY) === '1',
  )
  if (dismissed) return null
  return (
    <div className="onboarding-note">
      <OnboardingInfo />
      <button
        className="btn btn-small"
        onClick={() => {
          localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1')
          setDismissed(true)
        }}
      >
        Got it
      </button>
    </div>
  )
}

export function WallStep() {
  const wall = useAppStore((s) => s.wall)
  const unit = useAppStore((s) => s.unit)
  const blobUrls = useAppStore((s) => s.blobUrls)
  const setWallImage = useAppStore((s) => s.setWallImage)
  const setWallRect = useAppStore((s) => s.setWallRect)
  const setRealWidthCm = useAppStore((s) => s.setRealWidthCm)
  const setScaleMode = useAppStore((s) => s.setScaleMode)
  const setReferencePreset = useAppStore((s) => s.setReferencePreset)
  const setReferenceSize = useAppStore((s) => s.setReferenceSize)
  const snapReferenceRect = useAppStore((s) => s.snapReferenceRect)
  const setReferenceRect = useAppStore((s) => s.setReferenceRect)
  const rotateReference = useAppStore((s) => s.rotateReference)

  const suggestWallRect = useAppStore((s) => s.suggestWallRect)
  const loadSampleProject = useAppStore((s) => s.loadSampleProject)

  const [activeRect, setActiveRect] = useState<'area' | 'ref'>('area')
  const [suggestFailed, setSuggestFailed] = useState(false)
  const [loadingSample, setLoadingSample] = useState(false)
  const snapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(snapTimer.current), [])

  if (!wall) {
    return (
      <section className="step-panel">
        <h2>1. Your wall</h2>
        <OnboardingNote />
        <p className="muted">
          Take a photo of the wall straight-on (not at an angle) and upload it here.
        </p>
        <ImageDrop
          label="Drop a photo of your wall here, or click to browse"
          hint="JPG/PNG — a straight-on shot gives accurate measurements"
          onFile={(f) => void setWallImage(f)}
        />
        <p className="muted small">
          Just looking around?{' '}
          <button
            className="btn btn-small"
            disabled={loadingSample}
            onClick={() => {
              setLoadingSample(true)
              void loadSampleProject().finally(() => setLoadingSample(false))
            }}
          >
            {loadingSample ? 'Building the example…' : 'Load an example wall'}
          </button>{' '}
          — a furnished wall with six frames, ready to arrange. "Reset" clears it again.
        </p>
      </section>
    )
  }

  const url = blobUrls[wall.imageBlobId]
  const realSize = wallRealSizeCm(wall)
  const isReference = wall.scaleMode === 'reference'
  const ref = wall.reference
  const accuracy = referenceAccuracy(wall)

  const customSizeInput = (axis: 'w' | 'h') => {
    if (!ref) return null
    const value = axis === 'w' ? ref.widthCm : ref.heightCm
    return (
      <NumberField
        min={0.5}
        step={unit === 'cm' ? 0.5 : 0.25}
        value={Math.round(cmToUnit(value, unit) * 100) / 100}
        onCommit={(v) => {
          const cm = unitToCm(v, unit)
          setReferenceSize({
            w: axis === 'w' ? cm : ref.widthCm,
            h: axis === 'h' ? cm : ref.heightCm,
          })
          clearTimeout(snapTimer.current)
          snapTimer.current = setTimeout(snapReferenceRect, 400)
        }}
      />
    )
  }

  const overlayRects = [
    {
      id: 'area',
      rect: wall.rect,
      color: 'var(--accent)',
      label: 'Hanging area',
    },
    ...(isReference && ref
      ? [
          {
            id: 'ref',
            rect: ref.rect,
            color: 'var(--accent-2)',
            label: 'Reference object',
            aspectPx: ref.widthCm / ref.heightCm,
          },
        ]
      : []),
  ]

  return (
    <section className="step-panel">
      <h2>1. Your wall</h2>
      <p className="muted">
        Drag the rectangle over the area where the frames should hang.
        {isReference
          ? ' The scale comes from the reference object — mark it precisely.'
          : ' Then enter its real width; the height is derived from the photo.'}
      </p>
      <div className="wall-layout">
        <div className="wall-image">
          <div className="rect-toggle" style={{ marginBottom: 8 }}>
            {isReference && (
              <>
                <span className="muted small">Editing:</span>
                <button
                  className={`chip ${activeRect === 'area' ? 'chip-active' : ''}`}
                  onClick={() => setActiveRect('area')}
                >
                  Hanging area
                </button>
                <button
                  className={`chip ${activeRect === 'ref' ? 'chip-active' : ''}`}
                  onClick={() => setActiveRect('ref')}
                >
                  Reference object
                </button>
              </>
            )}
            <button
              className="btn btn-small"
              title="Guess the hanging area from the wall's colour"
              onClick={() => {
                setActiveRect('area')
                void suggestWallRect().then((ok) => setSuggestFailed(!ok))
              }}
            >
              Suggest area
            </button>
          </div>
          {suggestFailed && (
            <p className="muted small">
              Couldn't pick out a clear wall area in this photo — drag the rectangle yourself.
            </p>
          )}
          {url && (
            <RectOverlayEditor
              src={url}
              rects={overlayRects}
              activeId={isReference ? activeRect : 'area'}
              onActivate={(id) => setActiveRect(id as 'area' | 'ref')}
              onChange={(id, rect) => (id === 'area' ? setWallRect(rect) : setReferenceRect(rect))}
            />
          )}
        </div>
        <div className="side-form">
          <div className="field">
            <span>How should we get the scale?</span>
            <div className="rect-toggle">
              <button
                className={`chip ${!isReference ? 'chip-active' : ''}`}
                onClick={() => {
                  setScaleMode('measured')
                  setActiveRect('area')
                }}
              >
                I measured it
              </button>
              <button
                className={`chip ${isReference ? 'chip-active' : ''}`}
                onClick={() => {
                  setScaleMode('reference')
                  setActiveRect('ref')
                }}
              >
                Reference object
              </button>
            </div>
          </div>

          {!isReference && (
            <label className="field">
              <span>Width of the selected area ({unit})</span>
              <NumberField
                min={1}
                step={unit === 'cm' ? 1 : 0.5}
                value={Math.round(cmToUnit(wall.realWidthCm, unit) * 10) / 10}
                onCommit={(v) => setRealWidthCm(unitToCm(v, unit))}
              />
            </label>
          )}

          {isReference && ref && (
            <>
              <div className="field">
                <span>Object in the photo</span>
                <div className="preset-grid">
                  {REFERENCE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      className={`chip ${ref.presetId === p.id ? 'chip-active' : ''}`}
                      onClick={() => setReferencePreset(p.id)}
                    >
                      {p.label}
                    </button>
                  ))}
                  <button className="chip" title="Object is rotated 90°" onClick={rotateReference}>
                    ⟳ Rotate
                  </button>
                </div>
              </div>
              {ref.presetId === 'custom' && (
                <div className="field-row">
                  <label className="field">
                    <span>Object width ({unit})</span>
                    {customSizeInput('w')}
                  </label>
                  <label className="field">
                    <span>Object height ({unit})</span>
                    {customSizeInput('h')}
                  </label>
                </div>
              )}
              <p className="muted small">
                Tape it <strong>flat on the wall itself</strong> (not held in front — that skews the
                scale), photograph straight-on, then drag the amber box tightly around it.
              </p>
              {accuracy &&
                (accuracy.scaleError > ACCURACY_WARN_FRACTION ? (
                  <div className="banner-warn">
                    This object spans only ~{Math.round(accuracy.refPxW)} pixels in the photo —
                    expect roughly ±{formatLength(Math.max(1, accuracy.areaErrorCm), unit)} of error
                    across the area. Use a bigger object (a sheet of paper works great) or a closer
                    photo.
                  </div>
                ) : (
                  <div className="muted small">
                    Estimated accuracy: about ±
                    {formatLength(Math.max(0.1, accuracy.areaErrorCm), unit)} across the hanging
                    area.
                  </div>
                ))}
            </>
          )}

          <div className="field">
            <span>Hanging area size</span>
            <div className="derived-value">{formatSize(realSize.w, realSize.h, unit)}</div>
          </div>
          <ImageDrop compact label="Replace wall photo" onFile={(f) => void setWallImage(f)} />
        </div>
      </div>
    </section>
  )
}
