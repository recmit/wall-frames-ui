import { useEffect, useState } from 'react'
import { isFrameReady, useAppStore } from './state/store'
import { WallStep } from './components/wall/WallStep'
import { FramesStep } from './components/frames/FramesStep'
import { ArrangeStep } from './components/arrange/ArrangeStep'

type Step = 'wall' | 'frames' | 'arrange'

export default function App() {
  const hydrated = useAppStore((s) => s.hydrated)
  const hydrate = useAppStore((s) => s.hydrate)
  const wall = useAppStore((s) => s.wall)
  const frames = useAppStore((s) => s.frames)
  const unit = useAppStore((s) => s.unit)
  const setUnit = useAppStore((s) => s.setUnit)
  const resetProject = useAppStore((s) => s.resetProject)
  const [step, setStep] = useState<Step>('wall')

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  if (!hydrated) {
    return <div className="app-loading">Loading your project…</div>
  }

  const framesEnabled = wall !== null
  const arrangeEnabled = framesEnabled && frames.some(isFrameReady)

  const steps: Array<{ id: Step; label: string; enabled: boolean; hint: string }> = [
    { id: 'wall', label: '1 · Wall', enabled: true, hint: '' },
    {
      id: 'frames',
      label: '2 · Frames',
      enabled: framesEnabled,
      hint: 'Upload a wall photo first',
    },
    {
      id: 'arrange',
      label: '3 · Arrange',
      enabled: arrangeEnabled,
      hint: 'Add at least one frame with a photo first',
    },
  ]

  return (
    <div className="app">
      <header className="app-header">
        <h1>Wall Frames</h1>
        <nav className="steps-nav">
          {steps.map((s) => (
            <button
              key={s.id}
              className={`step-tab ${step === s.id ? 'active' : ''}`}
              disabled={!s.enabled}
              title={s.enabled ? undefined : s.hint}
              onClick={() => setStep(s.id)}
            >
              {s.label}
            </button>
          ))}
        </nav>
        <div className="header-actions">
          <div className="unit-toggle">
            <button className={unit === 'cm' ? 'active' : ''} onClick={() => setUnit('cm')}>
              cm
            </button>
            <button className={unit === 'in' ? 'active' : ''} onClick={() => setUnit('in')}>
              in
            </button>
          </div>
          <button
            className="btn btn-small btn-danger"
            onClick={() => {
              if (confirm('Start over? This deletes the wall, frames, and arrangement.')) {
                void resetProject().then(() => setStep('wall'))
              }
            }}
          >
            Reset
          </button>
        </div>
      </header>

      <main>
        {step === 'wall' && <WallStep />}
        {step === 'frames' && framesEnabled && <FramesStep />}
        {step === 'arrange' && arrangeEnabled && <ArrangeStep />}
      </main>
    </div>
  )
}
