import { describe, expect, it } from 'vitest'
import { annuity, average, budget, calculate, comparisonCsv, makeSchedule, weightedRate, windowCash, type Result } from './finance'
import { createScenario, products, type Product } from './model'
import { estimateIncome } from './income'

function result(s = createScenario(), p: Product = 'fixed', amount = 2000000, stress = 0): Result {
  const c = calculate(s, p, amount, stress)
  if (!c.ok) throw new Error(c.errors.join('; '))
  return c.value
}
describe('cash flow relationship acceptance', () => {
  for (const p of products) {
    it(`${p}: all four amounts respond exactly to housing, living and take-home deltas`, () => {
      const base = createScenario()
      for (const amount of base.amounts) {
        const r = result(base, p, amount)
        const housing = structuredClone(base); housing.housingTotal += 1000
        const living = structuredClone(base); living.expenses.dining += 1000
        const salary = structuredClone(base); salary.income.sharePct = 3
        expect(result(housing, p, amount).disposable - r.disposable).toBeCloseTo(-1000, 7)
        expect(result(living, p, amount).disposable - r.disposable).toBeCloseTo(-1000, 7)
        const delta = estimateIncome(salary.income).net - estimateIncome(base.income).net
        expect(delta).toBeGreaterThan(0)
        expect(result(salary, p, amount).disposable - r.disposable).toBeCloseTo(delta, 7)
      }
    })
  }
  it('uses only one total/detail mode and keeps fixed expenses out of consumption', () => {
    const s = createScenario()
    s.livingMode = 'total'
    s.expenses.groceries = 9000
    expect(budget(s).living).toBe(5000)
    s.livingMode = 'detail'
    expect(budget(s).living).toBe(11600)
    const r = result(s)
    expect(r.available - r.disposable).toBe(11600)
  })
  it('includes existing and unused credit in debt factor but not in income', () => {
    const s = createScenario()
    const before = result(s)
    s.existingDebt = 100000; s.unusedCredit = 50000
    const after = result(s)
    expect(after.debtFactor! - before.debtFactor!).toBeCloseTo(150000 / ((s.income.gross + s.otherGross) * 12), 10)
    expect(after.disposable).toBe(before.disposable)
    s.income.gross = 0; s.otherGross = 0
    expect(result(s).debtFactor).toBeNull()
  })
  it('does not count missing bank financing as a completed purchase', () => {
    const s = createScenario()
    expect(result(s).bankPrincipal).toBe(400000)
    s.bankMode = 'none'
    const c = calculate(s, 'fixed', 2000000)
    expect(c.ok).toBe(false)
    if (!c.ok) expect(c.errors[0]).toContain('未融资')
  })
})

describe('bond proceeds, financing and initial LTV', () => {
  it('uses price after deduction and solves financed fee circularity', () => {
    const s = createScenario()
    s.loans.fixed.bondPrice = 95
    s.financeFees = true; s.setupFee = 4000; s.registrationFee = 20000; s.settlementPct = 0.15; s.transactionFee = 10000
    const r = result(s)
    const settlement = r.principal * 0.95 * 0.0015
    expect(r.principal * 0.95 - 24000 - settlement).toBeCloseTo(2000000, 6)
    expect(r.cashUpfront).toBe(s.downPayment + s.transactionFee)
    expect(r.fees).toBeCloseTo(24000 + settlement)
    s.financeFees = false
    const cash = result(s)
    expect(cash.principal * 0.95).toBeCloseTo(2000000)
    expect(cash.cashUpfront).toBeCloseTo(s.downPayment + s.transactionFee + cash.fees)
  })
  it('bond discount increases nominal debt, not cash-value LTV or net proceeds', () => {
    const s = createScenario()
    s.loans.fixed.bondPrice = 100
    const par = result(s)
    s.loans.fixed.bondPrice = 95
    const discount = result(s)
    expect(discount.principal).toBeGreaterThan(par.principal)
    expect(discount.amount).toBe(par.amount)
    expect(discount.ltv).toBeCloseTo(par.ltv, 8)
    expect(discount.nominalLtv).toBeGreaterThan(par.nominalLtv)
  })
  it('uses cash-value 80% limit while financing fees consumes additional capacity', () => {
    const s = createScenario()
    s.price = 2500000; s.valuation = 2500000; s.loans.fixed.bondPrice = 100
    expect(calculate(s, 'fixed', 2000000).ok).toBe(true)
    s.loans.fixed.bondPrice = 99
    expect(calculate(s, 'fixed', 2000000).ok).toBe(true)
    s.financeFees = true; s.setupFee = 4000
    const c = calculate(s, 'fixed', 2000000)
    expect(c.ok).toBe(false)
    if (!c.ok) expect(c.errors[0]).toContain('80%')
  })
  it('uses the bank valuation for LTV but the purchase price for the cash gap', () => {
    const s = createScenario()
    s.valuation = 2400000
    expect(calculate(s, 'fixed', 2000000).ok).toBe(false)
    s.valuation = 4000000
    const r = result(s)
    expect(r.ltv).toBeCloseTo(50)
    expect(r.bankPrincipal).toBe(400000)
  })
})

describe('contribution and amortization', () => {
  it('weights original LTV bands without using the 80% weighted rate on every loan', () => {
    expect(weightedRate(800000, 2000000, [0.4, 0.8, 1.2])).toBeCloseTo(0.4)
    expect(weightedRate(1200000, 2000000, [0.4, 0.8, 1.2])).toBeCloseTo(0.533333333)
    expect(weightedRate(1600000, 2000000, [0.4, 0.8, 1.2])).toBeCloseTo(0.7)
    expect(() => weightedRate(1700000, 2000000, [0.4, 0.8, 1.2])).toThrow('80%')
  })
  it('missing or unchecked bidrag blocks precise payments, even when the rate is entered', () => {
    const s = createScenario(false)
    let c = calculate(s, 'fixed', 2000000)
    expect(c.ok).toBe(false)
    if (!c.ok) expect(c.errors[0]).toContain('需要已核验 bidrag')
    s.loans.fixed.bidragMode = 'flat'; s.loans.fixed.bidragFlat = 0.6
    expect(calculate(s, 'fixed', 2000000).ok).toBe(false)
    Object.assign(s.loans.fixed, { bidragChecked: true, bidragAsOf: '2026-01-01', bidragSource: 'https://example.com/reviewed' })
    c = calculate(s, 'fixed', 2000000)
    expect(c.ok).toBe(true)
    s.loans.fixed.bidragAsOf = '2099-01-01'
    expect(calculate(s, 'fixed', 2000000).ok).toBe(false)
  })
  it('amortizes to zero and never deducts principal from taxable financing costs', () => {
    const s = createScenario()
    const r = result(s)
    expect(r.schedule).toHaveLength(360)
    expect(r.schedule.at(-1)!.balance).toBeLessThan(0.000001)
    expect(r.schedule.reduce((a, x) => a + x.principal, 0)).toBeCloseTo(r.principal, 5)
    for (const row of r.schedule) {
      expect(row.gross).toBeCloseTo(row.interest + row.principal + row.contribution, 8)
      expect(row.tax).toBeCloseTo((row.interest + row.contribution) * 0.256, 8)
    }
    expect(r.first.net).not.toBe(r.annual.net)
    s.taxAlreadyIncluded = true
    const included = result(s)
    expect(included.first.tax).toBe(0)
    expect(included.first.net).toBe(included.first.gross)
  })
  it('keeps principal through IO, removes IO surcharge afterward and pays off on time', () => {
    const s = createScenario(); s.ioYears = 10
    const r = result(s)
    expect(r.schedule[119].balance).toBe(r.principal)
    expect(r.schedule[119].principal).toBe(0)
    expect(r.schedule[120].principal).toBeGreaterThan(0)
    expect(r.schedule[119].contribution).toBeGreaterThan(r.schedule[120].contribution)
    expect(r.schedule.at(-1)!.balance).toBeLessThan(0.000001)
    expect(r.schedule[120].gross).toBeGreaterThan(r.schedule[119].gross)
  })
  it('handles zero interest without NaN and rejects invalid imports at the calculation boundary', () => {
    const rows = makeSchedule(120000, 0, 12, 0, 0, 0, 25.6)
    expect(rows[0].gross).toBe(10000)
    expect(rows.at(-1)!.balance).toBe(0)
    const s = createScenario()
    for (const bad of [NaN, Infinity, -1, 0]) {
      s.price = bad
      expect(calculate(s, 'fixed', 2000000).ok).toBe(false)
    }
    expect(annuity(120000, 0, 12)).toBe(10000)
  })
  it('models real quarterly amortization separately from monthly debit timing', () => {
    const s = createScenario()
    s.paymentsPerYear = 4
    expect(calculate(s, 'fixed', 2000000).ok).toBe(false)
    s.quarterlyExtra = 0.05
    const quarterly = result(s)
    expect(quarterly.schedule[0].balance).toBe(quarterly.principal)
    expect(quarterly.schedule[2].balance).toBeLessThan(quarterly.principal)
    expect(quarterly.schedule.at(-1)!.balance).toBeLessThan(0.000001)
    expect(quarterly.first.interest).toBeCloseTo(quarterly.principal * 0.04 / 12)
    s.loans.kort.resetAfterMonths = 1
    expect(calculate(s, 'kort', 2000000).ok).toBe(false)
  })
})

describe('future resets, stress and export', () => {
  it('applies stress only after the actual future reset, retaining the remaining maturity', () => {
    const s = createScenario()
    for (const p of ['kort', 'f3', 'f5'] as const) {
      const base = result(s, p)
      const reset = s.loans[p].resetAfterMonths
      const stress = result(s, p, 2000000, 3)
      expect(stress.schedule.slice(0, reset)).toEqual(base.schedule.slice(0, reset))
      expect(stress.schedule[reset].net).toBeGreaterThan(base.schedule[reset].net)
      expect(stress.schedule[reset].opening).toBeCloseTo(base.schedule[reset].opening, 7)
      expect(windowCash(s, stress, reset).cash).toBeLessThan(windowCash(s, base, reset).cash)
      expect(stress.schedule.at(-1)!.balance).toBeLessThan(0.000001)
    }
    expect(result(s, 'fixed', 2000000, 3).schedule).toEqual(result(s).schedule)
  })
  it('pads paid-off months with zero payments in a 12-month future window', () => {
    const s = createScenario(); s.years = 1
    const r = result(s)
    expect(windowCash(s, r, 11).mortgage.net).toBeCloseTo(r.schedule[11].net / 12)
  })
  it('exports all 16 comparisons and visible missing-data states instead of fake figures', () => {
    const s = createScenario()
    expect(comparisonCsv(s).split('\r\n')).toHaveLength(17)
    s.loans.fixed.bidragMode = 'missing'
    expect(comparisonCsv(s)).toContain('需要已核验 bidrag')
    expect(comparisonCsv(s)).not.toMatch(/NaN|Infinity/)
    expect(average(result().schedule.slice(0, 12)).net).toBe(result().annual.net)
  })
})
