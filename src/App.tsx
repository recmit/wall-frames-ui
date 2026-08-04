import { useEffect, useRef, useState } from 'react'
import { isFrameReady, useAppStore } from './state/store'
import { PROJECT_FILE_EXT, projectFileName } from './state/projectFile'
import { OnboardingInfo } from './components/common/OnboardingInfo'
import { WallStep } from './components/wall/WallStep'
import { FramesStep } from './components/frames/FramesStep'
import { ArrangeStep } from './components/arrange/ArrangeStep'

type Step = 'wall' | 'frames' | 'arrange'

/** Hand a generated blob to the browser's downloads, Safari included. */
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  // Safari reads the URL asynchronously; revoking immediately can truncate it.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export default function App() {
  const hydrated = useAppStore((s) => s.hydrated)
  const hydrate = useAppStore((s) => s.hydrate)
  const wall = useAppStore((s) => s.wall)
  const frames = useAppStore((s) => s.frames)
  const unit = useAppStore((s) => s.unit)
  const setUnit = useAppStore((s) => s.setUnit)
  const resetProject = useAppStore((s) => s.resetProject)
  const exportProject = useAppStore((s) => s.exportProject)
  const importProject = useAppStore((s) => s.importProject)
  const [step, setStep] = useState<Step>('wall')
  const [busy, setBusy] = useState<'save' | 'open' | null>(null)
  const [showHelp, setShowHelp] = useState(false)
  const openInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  async function handleSave() {
    setBusy('save')
    try {
      downloadBlob(await exportProject(), projectFileName())
    } catch {
      alert("Sorry — the project couldn't be saved to a file.")
    } finally {
      setBusy(null)
    }
  }

  async function handleOpen(file: File) {
    const hasWork = wall !== null || frames.length > 0
    if (hasWork && !confirm('Opening a project replaces what you have here. Continue?')) return
    setBusy('open')
    try {
      const { missingImages } = await importProject(file)
      setStep('wall')
      if (missingImages > 0) {
        alert(
          `Project opened, but ${missingImages} image${missingImages === 1 ? '' : 's'} were missing from the file.`,
        )
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : "That file couldn't be opened.")
    } finally {
      setBusy(null)
    }
  }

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

  const stepIndex = steps.findIndex((s) => s.id === step)
  const prevStep = stepIndex > 0 ? steps[stepIndex - 1] : null
  const nextStep = stepIndex < steps.length - 1 ? steps[stepIndex + 1] : null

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
            className="btn btn-small"
            disabled={busy !== null}
            title="Save this project to a file you can back up or send to someone"
            onClick={() => void handleSave()}
          >
            {busy === 'save' ? 'Saving…' : 'Save to file'}
          </button>
          <button
            className="btn btn-small"
            disabled={busy !== null}
            title="Open a project file saved from Wall Frames"
            onClick={() => openInputRef.current?.click()}
          >
            {busy === 'open' ? 'Opening…' : 'Open file'}
          </button>
          <input
            ref={openInputRef}
            type="file"
            accept={`${PROJECT_FILE_EXT},application/json`}
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              // Reset so picking the same file twice in a row still fires.
              e.target.value = ''
              if (file) void handleOpen(file)
            }}
          />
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
          <button
            className="btn btn-small btn-round"
            title="What is this app, and how do I install it?"
            onClick={() => setShowHelp(true)}
          >
            ?
          </button>
        </div>
      </header>

      <div className="step-nav-bar">
        <button
          className="btn btn-small"
          disabled={!prevStep}
          onClick={() => prevStep && setStep(prevStep.id)}
        >
          ← Back
        </button>
        <button
          className="btn btn-small btn-primary"
          disabled={!nextStep || !nextStep.enabled}
          title={nextStep && !nextStep.enabled ? nextStep.hint : undefined}
          onClick={() => nextStep?.enabled && setStep(nextStep.id)}
        >
          {nextStep ? `Next: ${nextStep.label} →` : 'Done'}
        </button>
      </div>

      <main>
        {step === 'wall' && <WallStep />}
        {step === 'frames' && framesEnabled && <FramesStep />}
        {step === 'arrange' && arrangeEnabled && <ArrangeStep />}
      </main>

      {showHelp && (
        <div className="modal-backdrop" onClick={() => setShowHelp(false)}>
          <div className="modal help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>About Wall Frames</h2>
              <button className="btn" onClick={() => setShowHelp(false)}>
                Close
              </button>
            </div>
            <OnboardingInfo />
          </div>
        </div>
      )}
    </div>
  )
}
