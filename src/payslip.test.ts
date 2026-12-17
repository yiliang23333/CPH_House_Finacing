import { describe, expect, it } from 'vitest'
import { estimateIncome, incomeProblems, anonymousIncome, type IncomeInput } from './income'
import { createScenario, scenarioSchema, scenarioShape } from './model'
import { calculate } from './finance'
import { parsePayslip, parsePayslipRows, rowsFromBoxes, toIncomePatch, type Box } from './payslip'
import { parseImport } from './storage'
import { trMsg } from './i18n'

// Anonymous, synthetic payslips only.
const apply = (patch: Partial<IncomeInput>): IncomeInput => ({ ...anonymousIncome(), ...patch })

const ytdText = [
  'Lønseddel for perioden 01.03.2025 - 31.03.2025   Medarbejdernr. 123456',
  'Tekst                 Sats        Beløb       Akkumuleret',
  'Månedsløn                       40.000,00     440.000,00',
  'Medarbejderaktier     5%        -2.000,00     -22.000,00',
  'Pension egen andel    4%        -1.600,00     -17.600,00',
  'ATP                               -99,00      -1.089,00',
  'AM-bidrag             8%        -2.904,08     -31.944,88',
  'A-skat               38%       -11.459,49    -126.054,39',
  'Udbetaling til NemKonto 1234-0012345678     21.937,43   241.311,73',
]

describe('payslip column and sign handling', () => {
  it('reads the current-period column, not the year-to-date column, from plain text', () => {
    const r = parsePayslip(ytdText.join('\n'))
    expect(r.gross?.value).toBe(40000)
    expect(r.share?.value).toBe(2000)
    expect(r.am?.value).toBeCloseTo(2904.08, 2)
    expect(r.aTax?.value).toBeCloseTo(11459.49, 2)
    expect(r.taxRate?.value).toBe(38)
    expect(r.net?.value).toBe(21937.43)
    expect(r.net?.negative).toBe(false)
  })
  it('reads the withholding rate from a Trækprocent row, prefers it over the A-skat rate column and ignores AM-bidrag 8%', () => {
    expect(parsePayslip(['Månedsløn 40.000,00', 'AM-bidrag 8% -2.904,08', 'Trækprocent 37 %'].join('\n')).taxRate?.value).toBe(37)
    expect(parsePayslip(['Månedsløn 40.000,00', 'A-skat 38% -11.459,49', 'Trækprocent 37,5 %'].join('\n')).taxRate?.value).toBe(37.5)
    expect(parsePayslip(['Månedsløn 40.000,00', 'AM-bidrag 8% -2.904,08', 'A-skat -11.459,49'].join('\n')).taxRate).toBeUndefined()
  })
  it('uses x positions of the amount column when words come with boxes', () => {
    const words: Box[] = []
    const put = (y: number, cells: [string, number][]) => { for (const [text, x] of cells) for (const [k, w] of text.split(' ').entries()) words.push({ text: w, x0: x + k * 60, x1: x + k * 60 + 50, y0: y, y1: y + 12 }) }
    put(10, [['Tekst', 10], ['Beløb', 300], ['Akkumuleret', 450]])
    put(30, [['Månedsløn', 10], ['40.000,00', 300], ['440.000,00', 450]])
    put(50, [['A-skat', 10], ['-11.459,49', 300], ['-126.054,39', 450]])
    put(70, [['Til udbetaling', 10], ['21.937,43', 300], ['241.311,73', 450]])
    const r = parsePayslipRows(rowsFromBoxes(words))
    expect(r.gross?.value).toBe(40000)
    expect(r.aTax?.value).toBeCloseTo(11459.49, 2)
    expect(r.net?.value).toBe(21937.43)
  })
  it('handles trailing minus, parentheses and ignores dates and account numbers', () => {
    const r = parsePayslip(['Løn 01.04-30.04 41.234,00', 'A-skat 9.876,54-', 'ATP (99,00)', 'Nettoløn overført til konto 9999-1234567890 25.000,12'].join('\n'))
    expect(r.gross?.value).toBe(41234)
    expect(r.aTax?.value).toBeCloseTo(9876.54, 2)
    expect(r.atp?.value).toBe(99)
    expect(r.net?.value).toBe(25000.12)
  })
  it('flags a negative net pay instead of treating it as income', () => {
    const r = parsePayslip(['Månedsløn 40.000,00', 'Til udbetaling -82.071,00'].join('\n'))
    expect(r.net?.negative).toBe(true)
    const { ok, warnings } = toIncomePatch({ gross: 40000, net: -82071 })
    expect(warnings.length).toBeGreaterThan(0)
    expect(ok && toIncomePatch({ gross: 40000, net: -82071 }).patch.refNet).toBeFalsy()
  })
})

describe('payslip → net income', () => {
  it('reproduces the confirmed net pay to the øre for an uneven share deduction', () => {
    const { patch, ok } = toIncomePatch({ gross: 41234, share: 1234.56, pension: 0, atp: 99, am: 3192.04, taxRate: 37, deduction: 5100, aTax: 11695.11, net: 25013.29 })
    expect(ok).toBe(true)
    const i = apply(patch)
    const e = estimateIncome(i)
    expect(e.basis).toBe('actual')
    expect(e.net).toBe(25013.29)
    expect(incomeProblems(i)).toHaveLength(0)
    // Changing the share rate becomes a payslip-based estimate.
    const other = estimateIncome({ ...i, sharePct: 10 })
    expect(other.basis).toBe('anchored')
    expect(other.net).toBeLessThan(25013.29)
    expect(other.net).toBeGreaterThan(0)
  })
  it('treats a missing share line as 0% rather than keeping the default', () => {
    const { patch } = toIncomePatch({ gross: 40000, am: 3200, taxRate: 38, deduction: 5000, net: 23000 })
    expect(patch.sharePct).toBe(0)
  })
  it('never derives a withholding rate above 70% from A-skat', () => {
    const { patch } = toIncomePatch({ gross: 40000, am: 3200, deduction: 36000, aTax: 11000, net: 25701 })
    expect(patch.taxRate === undefined || patch.taxRate <= 70).toBe(true)
  })
  it('derives the deduction from A-skat when the rate is printed', () => {
    const { patch } = toIncomePatch({ gross: 40000, share: 0, pension: 0, atp: 0, am: 3200, taxRate: 40, aTax: 12800 })
    expect(patch.deduction).toBeCloseTo(4800, 6)
  })
  it('rejects a reference that contradicts the model by more than 10% of gross', () => {
    const i = { ...anonymousIncome(), gross: 40000, sharePct: 0, calibrate: true, refGross: 40000, refSharePct: 5, refNet: 5000 }
    expect(estimateIncome(i).issues.some(x => x.level === 'error' && x.field === 'refNet')).toBe(true)
  })
})

describe('polluted plans from older versions', () => {
  const polluted = () => { const s = createScenario(); s.income.taxRate = 300; return s }
  it('loads, but blocks calculation in estimate mode with a field-level error', () => {
    const s = polluted()
    expect(scenarioShape.safeParse(s).success).toBe(true)
    const v = scenarioSchema.safeParse(s)
    expect(v.success).toBe(false)
    if (!v.success) { expect(v.error.issues[0].path).toEqual(['income', 'taxRate']); expect(trMsg(v.error.issues[0].message, 'en')).toContain('outside 0–70%') }
    expect(incomeProblems(s.income)[0]).toMatchObject({ field: 'taxRate', level: 'error' })
    expect(incomeProblems(s.income)[0].text.en).toContain('0–70%')
    expect(calculate(s, 'fixed', s.amounts[0]).ok).toBe(false)
  })
  it('is not blocked in direct mode and becomes valid once corrected', () => {
    const s = polluted()
    s.income.mode = 'direct'
    expect(scenarioSchema.safeParse(s).success).toBe(true)
    s.income.mode = 'estimate'
    expect(scenarioSchema.safeParse(s).success).toBe(false)
    s.income.taxRate = 40
    expect(scenarioSchema.safeParse(s).success).toBe(true)
    expect(calculate(s, 'fixed', s.amounts[0]).ok).toBe(true)
  })
  it('can be imported from a JSON backup for correction', () => {
    const file = JSON.stringify({ format: 'cph-house-financing', version: 2, scenario: polluted() })
    expect(() => parseImport(file)).not.toThrow()
  })
})
