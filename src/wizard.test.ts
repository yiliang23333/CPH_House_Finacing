import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analyse, spendingItems } from './analysis'
import { calculate } from './finance'
import { trMsg } from './i18n'
import { anonymousIncome, estimateIncome, netAtShare } from './income'
import { createScenario } from './model'
import { parseAmount, parsePayslip, toIncomePatch } from './payslip'

const cjk = /[\u4e00-\u9fff]/

describe('net income estimate', () => {
  it('follows the documented order of deductions for the anonymous default', () => {
    const i = anonymousIncome()
    const share = 48000 * 0.05, pension = 48000 * 0.04
    const amBase = 48000 - share - pension - 99
    const am = amBase * 0.08
    const tax = (amBase - am - 5500) * 0.38
    expect(estimateIncome(i).net).toBeCloseTo(48000 - share - pension - 99 - am - tax, 8)
    expect(estimateIncome(i).net).toBeCloseTo(26948.6, 1)
  })
  it('lowers net income monotonically as the share plan rises from 0 to 15%', () => {
    const i = anonymousIncome()
    const nets = [0, 1, 5, 7, 10, 15].map(p => netAtShare(i, p))
    for (let k = 1; k < nets.length; k++) expect(nets[k]).toBeLessThan(nets[k - 1])
    // Each point is taxed at the marginal keep rate, so it costs less than 1% of gross.
    const perPoint = netAtShare(i, 5) - netAtShare(i, 6)
    expect(perPoint).toBeCloseTo(480 * estimateIncome(i).marginalKeep, 6)
    expect(perPoint).toBeLessThan(480)
  })
  it('calibrates to a reference payslip and keeps the fixed difference for other share rates', () => {
    const i = { ...anonymousIncome(), calibrate: true, refGross: 40000, refSharePct: 10, refNet: 0 }
    i.refNet = estimateIncome({ ...i, calibrate: false, gross: 40000, sharePct: 10 }).net + 123
    expect(estimateIncome({ ...i, gross: 40000, sharePct: 10 }).net).toBeCloseTo(i.refNet, 8)
    expect(estimateIncome(i).residual).toBeCloseTo(123, 8)
  })
  it('uses the direct net amount in direct mode and never returns NaN', () => {
    expect(estimateIncome({ ...anonymousIncome(), mode: 'direct', directNet: 31000 }).net).toBe(31000)
    const zero = { ...anonymousIncome(), gross: 0, atp: 0, deduction: 0 }
    expect(Number.isFinite(estimateIncome(zero).net)).toBe(true)
  })
  it('labels every calculation step in both languages', () => {
    for (const step of estimateIncome({ ...anonymousIncome(), calibrate: true, refGross: 1, refNet: 1 }).steps) {
      if (!/^(AM-bidrag|A-skat)/.test(step.label.en)) expect(step.label.zh).toMatch(cjk)
      expect(step.label.en).not.toMatch(cjk)
    }
  })
})

describe('payslip parsing', () => {
  it('reads Danish and international number formats', () => {
    expect(parseAmount('42.500,00')).toBe(42500)
    expect(parseAmount('-1.234,50')).toBe(1234.5)
    expect(parseAmount('42,500.00')).toBe(42500)
    expect(parseAmount('3.400')).toBe(3400)
  })
  it('extracts confirmed fields from an anonymous payslip text', () => {
    const text = [
      'Lønseddel  Periode 01.01-31.01',
      'Månedsløn 40.000,00',
      'Medarbejderaktier 10% -4.000,00',
      'Egen pension 4% -1.600,00',
      'ATP -99,00',
      'AM-bidrag 8% -2.744,08',
      'Trækprocent 37 %',
      'Månedsfradrag 5.000,00',
      'A-skat -10.731,99',
      'Til udbetaling 20.824,93',
    ].join('\n')
    const r = parsePayslip(text)
    expect(r.gross?.value).toBe(40000)
    expect(r.share?.value).toBe(4000)
    expect(r.pension?.value).toBe(1600)
    expect(r.atp?.value).toBe(99)
    expect(r.am?.value).toBeCloseTo(2744.08, 2)
    expect(r.taxRate?.value).toBe(37)
    expect(r.deduction?.value).toBe(5000)
    expect(r.aTax?.value).toBeCloseTo(10731.99, 2)
    expect(r.net?.value).toBeCloseTo(20824.93, 2)
    const { patch, warnings } = toIncomePatch(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v!.value])))
    expect(patch).toMatchObject({ gross: 40000, sharePct: 10, pensionPct: 4, taxRate: 37, calibrate: true, refNet: 20824.93, refSharePct: 10 })
    expect(warnings).toHaveLength(0)
  })
  it('caps the share plan to 15% and asks for manual input when values are missing', () => {
    const { patch, warnings } = toIncomePatch({ gross: 30000, share: 6000 })
    expect(patch.sharePct).toBe(15)
    expect(warnings.length).toBeGreaterThanOrEqual(2)
    for (const w of warnings) { expect(w.zh).toMatch(cjk); expect(w.en).not.toMatch(cjk) }
    expect(toIncomePatch({}).warnings[0].en).toContain('Gross monthly salary')
  })
  it('derives the withholding rate from A-skat when the rate is not printed', () => {
    const { patch } = toIncomePatch({ gross: 40000, share: 0, pension: 0, atp: 0, am: 3200, deduction: 4800, aTax: 12800 })
    expect(patch.taxRate).toBe(40)
  })
})

describe('analysis page findings', () => {
  it('gives a bilingual verdict with findings for each selected model', () => {
    const s = createScenario()
    for (const p of s.selected) {
      const a = analyse(s, p, 0)
      expect(a.verdict).not.toBe('unavailable')
      expect(a.insights.length).toBeGreaterThan(3)
      for (const x of a.insights) { expect(x.text.zh).toMatch(cjk); expect(x.text.en).not.toMatch(cjk); expect(x.text.en).not.toMatch(/NaN|Infinity/) }
    }
  })
  it('becomes stricter when spending or rates rise', () => {
    const s = createScenario()
    const easy = analyse(s, 'fixed', 0).verdict
    expect(['comfortable', 'tight']).toContain(easy)
    s.expenses.carPayment = 20000
    expect(analyse(s, 'fixed', 0).verdict).toBe('shortfall')
    expect(analyse(s, 'fixed', 0).insights.some(x => x.level === 'warn' && x.text.en.startsWith('Car-related'))).toBe(true)
  })
  it('flags the +3 point reset stress for variable loans only', () => {
    const s = createScenario()
    expect(analyse(s, 'fixed', 0).stressCash).toBeNull()
    const kort = analyse(s, 'kort', 0)
    const r = calculate(s, 'kort', s.amounts[0])
    expect(kort.stressCash).not.toBeNull()
    expect(r.ok && kort.stressCash! < r.value.disposable).toBe(true)
  })
  it('ranks itemised spending against net income without double counting totals', () => {
    const s = createScenario()
    const items = spendingItems(s)
    expect(items.some(x => x.key === 'livingTotal')).toBe(false)
    expect(items[0].amount).toBeGreaterThanOrEqual(items[items.length - 1].amount)
    s.livingMode = 'total'
    expect(spendingItems(s).some(x => x.key === 'dining')).toBe(false)
  })
  it('reports calculation errors as findings instead of numbers', () => {
    const s = createScenario(); s.bankMode = 'none'
    const a = analyse(s, 'fixed', 0)
    expect(a.verdict).toBe('unavailable')
    expect(a.insights[0].text.en).toContain('unfinanced gap')
  })
})

describe('bilingual messages', () => {
  it('translates every engine, schema and storage message to English', () => {
    const files = ['finance.ts', 'market.ts', 'model.ts', 'storage.ts', 'ocr.ts', 'panels.tsx', '../scripts/refresh-data.ts'].map(f => readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'))
    const literals = files.flatMap(src => [...src.matchAll(/(?<=new Error\(|warnings\.push\(|errors: \[|\.min\(1, |message: |\}, |review \? |review \? '[^']*' : )'([^']*[\u4e00-\u9fff][^']*)'/g)].map(m => m[1]))
    expect(literals.length).toBeGreaterThan(30)
    for (const message of literals) expect(trMsg(message, 'en'), message).not.toMatch(cjk)
  })
  it('translates dynamic error messages', () => {
    const s = createScenario(); s.downPayment = 100000
    const c = calculate(s, 'fixed', 3000000)
    expect(c.ok).toBe(false)
    if (!c.ok) expect(trMsg(c.errors[0], 'en')).toMatch(/^LTV [\d.]+% exceeds/)
    expect(trMsg('任意中文', 'zh')).toBe('任意中文')
  })
})
