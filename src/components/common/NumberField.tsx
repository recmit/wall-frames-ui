import { useEffect, useState } from 'react'

interface Props {
  value: number
  onCommit: (v: number) => void
  min?: number
  step?: number
  className?: string
}

/**
 * A number input that lets the field go empty or transiently invalid while
 * typing (e.g. clearing every digit to start fresh) instead of snapping back
 * to the last committed value on every keystroke. Only valid positive numbers
 * are committed upstream; the displayed text re-syncs from `value` whenever it
 * changes for a reason other than this field's own `onCommit` call.
 */
export function NumberField({ value, onCommit, min = 0, step = 1, className }: Props) {
  const [text, setText] = useState(() => String(value))

  useEffect(() => {
    setText(String(value))
  }, [value])

  return (
    <input
      type="number"
      className={className}
      min={min}
      step={step}
      value={text}
      onChange={(e) => {
        const raw = e.target.value
        setText(raw)
        const v = parseFloat(raw)
        if (Number.isFinite(v) && v > 0) onCommit(v)
      }}
    />
  )
}
