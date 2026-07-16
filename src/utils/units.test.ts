import { describe, expect, it } from 'vitest'
import { cmToIn, cmToUnit, formatLength, inToCm, unitToCm } from './units'

describe('units', () => {
  it('round-trips cm ↔ inches', () => {
    for (const v of [0, 1, 2.54, 30, 152.4]) {
      expect(inToCm(cmToIn(v))).toBeCloseTo(v, 10)
    }
  })

  it('converts known values', () => {
    expect(cmToIn(2.54)).toBeCloseTo(1)
    expect(inToCm(12)).toBeCloseTo(30.48)
    expect(cmToUnit(100, 'cm')).toBe(100)
    expect(cmToUnit(2.54, 'in')).toBeCloseTo(1)
    expect(unitToCm(1, 'in')).toBeCloseTo(2.54)
    expect(unitToCm(7, 'cm')).toBe(7)
  })

  it('formats lengths in both units', () => {
    expect(formatLength(120, 'cm')).toBe('120 cm')
    expect(formatLength(120.56, 'cm')).toBe('120.6 cm')
    expect(formatLength(2.54, 'in')).toBe('1 in')
  })
})
