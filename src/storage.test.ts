import { describe, expect, it } from 'vitest'
import { createScenario } from './model'
import { parseImport } from './storage'

describe('private scenario file validation', () => {
  it('round-trips an anonymous scenario', () => {
    const s = createScenario()
    expect(parseImport(JSON.stringify({ format: 'cph-house-financing', version: 1, scenario: s }))).toEqual(s)
  })
  it('rejects unknown shapes, dangerous URLs, invalid IO and oversized data', () => {
    expect(() => parseImport('{"version":1}')).toThrow()
    expect(() => parseImport('a'.repeat(1_000_001))).toThrow('1 MB')
    const s = createScenario(); s.ioYears = s.years
    expect(() => parseImport(JSON.stringify({ format: 'cph-house-financing', version: 1, scenario: s }))).toThrow()
    s.ioYears = 0; s.loans.fixed.source = 'javascript:alert(1)'
    expect(() => parseImport(JSON.stringify({ format: 'cph-house-financing', version: 1, scenario: s }))).toThrow()
    s.loans.fixed.source = 'https://user:password@example.com'
    expect(() => parseImport(JSON.stringify({ format: 'cph-house-financing', version: 1, scenario: s }))).toThrow()
  })
})
