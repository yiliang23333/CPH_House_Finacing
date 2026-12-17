import { describe, expect, it } from 'vitest'
import { createScenario } from './model'
import { parseImport } from './storage'

describe('private scenario file validation', () => {
  it('round-trips an anonymous scenario', () => {
    const s = createScenario()
    expect(parseImport(JSON.stringify({ format: 'cph-house-financing', version: 2, scenario: s }))).toEqual(s)
  })
  it('upgrades a version 1 export to direct net income without losing the chosen salary scenario', () => {
    const { income: _income, otherGross: _other, selected: _selected, ...rest } = createScenario()
    const v1 = { ...rest, version: 1, salaryPreset: 'five', netSeven: 30000, netFive: 30600, customNet: 1, grossMonthly: 60000 }
    const s = parseImport(JSON.stringify({ format: 'cph-house-financing', version: 1, scenario: v1 }))
    expect(s.version).toBe(2)
    expect(s.income).toMatchObject({ mode: 'direct', directNet: 30600, gross: 60000 })
    expect(s.selected).toEqual(['fixed', 'kort', 'f3', 'f5'])
  })
  it('rejects unknown shapes, dangerous URLs, invalid IO and oversized data', () => {
    expect(() => parseImport('{"version":1}')).toThrow()
    const none = createScenario(); none.selected = []
    expect(() => parseImport(JSON.stringify({ format: 'cph-house-financing', version: 2, scenario: none }))).toThrow()
    expect(() => parseImport('a'.repeat(1_000_001))).toThrow('1 MB')
    const s = createScenario(); s.ioYears = s.years
    expect(() => parseImport(JSON.stringify({ format: 'cph-house-financing', version: 2, scenario: s }))).toThrow()
    s.ioYears = 0; s.loans.fixed.source = 'javascript:alert(1)'
    expect(() => parseImport(JSON.stringify({ format: 'cph-house-financing', version: 2, scenario: s }))).toThrow()
    s.loans.fixed.source = 'https://user:password@example.com'
    expect(() => parseImport(JSON.stringify({ format: 'cph-house-financing', version: 2, scenario: s }))).toThrow()
  })
})
