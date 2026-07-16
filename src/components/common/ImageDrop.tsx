import { useRef, useState, type ReactNode } from 'react'

interface Props {
  label: ReactNode
  hint?: string
  onFile: (file: File) => void
  compact?: boolean
}

/** Drag-and-drop / click-to-browse image upload target. */
export function ImageDrop({ label, hint, onFile, compact }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0]
    if (file && file.type.startsWith('image/')) onFile(file)
  }

  return (
    <div
      className={`image-drop ${compact ? 'compact' : ''} ${dragOver ? 'drag-over' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        handleFiles(e.dataTransfer.files)
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          handleFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <div className="image-drop-label">{label}</div>
      {hint && <div className="image-drop-hint">{hint}</div>}
    </div>
  )
}
