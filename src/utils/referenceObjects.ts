/**
 * Objects of standardized real-world size that can calibrate a photo's scale.
 * Dimensions in cm, landscape orientation (width = long side); the user can
 * rotate in the UI. Bigger objects give better accuracy — accuracy is limited
 * by edge-marking error in pixels, so a coin-sized object is deliberately not
 * offered (≈5–10% scale error on a whole-wall photo).
 */
export interface ReferencePreset {
  id: string
  label: string
  widthCm: number
  heightCm: number
}

export const REFERENCE_PRESETS: ReferencePreset[] = [
  { id: 'a4', label: 'A4 paper', widthCm: 29.7, heightCm: 21.0 },
  { id: 'letter', label: 'US Letter', widthCm: 27.94, heightCm: 21.59 },
  { id: 'dollar', label: 'Dollar bill', widthCm: 15.6, heightCm: 6.6 },
  { id: 'card', label: 'Credit card', widthCm: 8.56, heightCm: 5.4 },
  { id: 'custom', label: 'Custom…', widthCm: 20, heightCm: 20 },
]

export function referencePreset(id: string): ReferencePreset {
  return REFERENCE_PRESETS.find((p) => p.id === id) ?? REFERENCE_PRESETS[0]
}
