import { useRef, useState } from 'react'

interface FontSizeInputProps {
  className?: string
  min: number
  max: number
  value: number
  onChange: (value: number) => void
}

/**
 * A number field that can be cleared and retyped. What is being typed stays as
 * text; only sizes within the range are reported while typing. Leaving the field
 * clamps an out-of-range number. An empty field reverts to its pre-edit size.
 */
export function FontSizeInput({ className, min, max, value, onChange }: FontSizeInputProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const sizeOnFocus = useRef(value)
  return (
    <input
      className={className}
      type="number"
      min={min}
      max={max}
      value={draft ?? value}
      onFocus={() => {
        sizeOnFocus.current = value
      }}
      onChange={(e) => {
        const text = e.target.value
        setDraft(text)
        const size = Number(text)
        if (text !== '' && size >= min && size <= max) onChange(size)
      }}
      onBlur={() => {
        if (draft === null) return
        const size =
          draft === '' ? sizeOnFocus.current : Math.min(max, Math.max(min, Number(draft)))
        if (size !== value) onChange(size)
        setDraft(null)
      }}
    />
  )
}
