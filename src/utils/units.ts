import type { Unit } from '../types'

export const CM_PER_INCH = 2.54

export function cmToIn(cm: number): number {
  return cm / CM_PER_INCH
}

export function inToCm(inches: number): number {
  return inches * CM_PER_INCH
}

export function cmToUnit(cm: number, unit: Unit): number {
  return unit === 'cm' ? cm : cmToIn(cm)
}

export function unitToCm(value: number, unit: Unit): number {
  return unit === 'cm' ? value : inToCm(value)
}

/** Format a length stored in cm for display in the given unit, e.g. "12.5 cm" or "4.9 in". */
export function formatLength(cm: number, unit: Unit, decimals = 1): string {
  const v = cmToUnit(cm, unit)
  const rounded = v.toFixed(decimals).replace(/\.0+$/, '')
  return `${rounded} ${unit}`
}

export function formatSize(wCm: number, hCm: number, unit: Unit): string {
  const w = cmToUnit(wCm, unit).toFixed(1).replace(/\.0$/, '')
  const h = cmToUnit(hCm, unit).toFixed(1).replace(/\.0$/, '')
  return `${w} × ${h} ${unit}`
}
