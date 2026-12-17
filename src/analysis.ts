import { budget, calculate, windowCash, type Result } from './finance'
import { estimateIncome } from './income'
import { trMsg, type Txt } from './i18n'
import { budgetKeys, expenseNames, expenseNamesEn, productNames, type Product, type Scenario } from './model'

export type Level = 'good' | 'info' | 'warn' | 'risk'
export type Verdict = 'comfortable' | 'tight' | 'stretched' | 'shortfall' | 'unavailable'
export interface Insight { level: Level; text: Txt }
export interface SpendItem { key: string; name: Txt; amount: number; share: number }
export interface Analysis { verdict: Verdict; insights: Insight[]; spending: SpendItem[]; stressCash: number | null; buffer: number | null }

const kr = (n: number) => new Intl.NumberFormat('da-DK', { maximumFractionDigits: 0 }).format(Math.round(n))

export function spendingItems(s: Scenario): SpendItem[] {
  const income = budget(s).income
  const keys: string[] = [...budgetKeys.fixed]
  if (s.livingMode === 'detail') keys.push(...budgetKeys.living)
  if (s.housingMode === 'detail') keys.push(...budgetKeys.housing)
  const items: SpendItem[] = keys.map(k => ({ key: k, name: { zh: expenseNames[k], en: expenseNamesEn[k] }, amount: s.expenses[k as keyof Scenario['expenses']], share: 0 }))
  if (s.livingMode === 'total') items.push({ key: 'livingTotal', name: { zh: '日常消费总额', en: 'Living costs (total)' }, amount: s.livingTotal, share: 0 })
  if (s.housingMode === 'total') items.push({ key: 'housingTotal', name: { zh: '住宅费用总额', en: 'Housing costs (total)' }, amount: s.housingTotal, share: 0 })
  return items.filter(i => i.amount > 0).map(i => ({ ...i, share: income > 0 ? i.amount / income : 0 })).sort((a, b) => b.amount - a.amount)
}

export function stressCash(s: Scenario, r: Result, delta = 3): number | null {
  if (r.product === 'fixed') return null
  const reset = s.loans[r.product].resetAfterMonths
  if (reset >= r.schedule.length) return null
  const c = calculate(s, r.product, r.amount, delta)
  return c.ok ? windowCash(s, c.value, reset).cash : null
}

export function analyse(s: Scenario, product: Product, index: number): Analysis {
  const c = calculate(s, product, s.amounts[index])
  const spending = spendingItems(s)
  if (!c.ok) {
    return { verdict: 'unavailable', spending, stressCash: null, buffer: null,
      insights: c.errors.map(e => ({ level: 'risk' as const, text: { zh: e, en: trMsg(e, 'en') } })) }
  }
  const r = c.value
  const b = budget(s)
  const insights: Insight[] = []
  const add = (level: Level, zh: string, en: string) => insights.push({ level, text: { zh, en } })
  const reserve = s.reserve
  const outflow = r.annual.net + r.annualBank.net + b.housing + b.fixed + b.living
  const buffer = outflow > 0 ? r.liquidity / outflow : null

  if (r.disposable < 0) add('risk', `消费后每月缺口 ${kr(-r.disposable)} kr.：收入不足以覆盖月供与开销。`, `Monthly shortfall of ${kr(-r.disposable)} kr. after spending: income does not cover payments and costs.`)
  else if (r.disposable < reserve) add('warn', `消费后结余 ${kr(r.disposable)} kr.，低于储备目标 ${kr(reserve)} kr.。`, `Cash left after spending is ${kr(r.disposable)} kr., below your reserve target of ${kr(reserve)} kr.`)
  else add('good', `消费后每月仍结余 ${kr(r.disposable)} kr.，高于储备目标 ${kr(reserve)} kr.。`, `You keep ${kr(r.disposable)} kr. a month after spending, above your reserve target of ${kr(reserve)} kr.`)

  if (r.liquidity < 0) add('risk', `成交资金缺 ${kr(-r.liquidity)} kr.（首付 + 一次性费用）。`, `Closing funds are short by ${kr(-r.liquidity)} kr. (down payment + one-off costs).`)
  else if (buffer !== null && buffer < 3) add('warn', `成交后流动资金 ${kr(r.liquidity)} kr.，约 ${buffer.toFixed(1)} 个月总支出，低于常见的 3 个月缓冲。`, `Liquid funds after closing are ${kr(r.liquidity)} kr., about ${buffer.toFixed(1)} months of outgoings — below a common 3-month buffer.`)
  else add('good', `成交后流动资金 ${kr(r.liquidity)} kr.${buffer !== null ? `，约 ${buffer.toFixed(1)} 个月总支出` : ''}。`, `Liquid funds after closing: ${kr(r.liquidity)} kr.${buffer !== null ? `, about ${buffer.toFixed(1)} months of outgoings` : ''}.`)

  const stress = stressCash(s, r)
  if (product === 'fixed') add('info', '固定利率：抵押利率在整个期限内不随市场重置；bidrag、银行贷款和生活成本仍可能变化。', 'Fixed rate: the mortgage rate does not reset with the market; bidrag, the bank loan and living costs can still change.')
  else if (stress === null) add('info', '在贷款期内没有利率重置压力窗口。', 'There is no rate-reset stress window within the loan term.')
  else if (stress < 0) add('risk', `重置后利率 +3 个百分点时，每月缺口约 ${kr(-stress)} kr.。`, `If the rate is 3 points higher after the reset, the monthly shortfall is about ${kr(-stress)} kr.`)
  else if (stress < reserve) add('warn', `重置后利率 +3 个百分点时结余约 ${kr(stress)} kr.，低于储备目标。`, `With +3 points after the reset you keep about ${kr(stress)} kr., below your reserve target.`)
  else add('good', `重置后利率 +3 个百分点时仍结余约 ${kr(stress)} kr.。`, `Even with +3 points after the reset you keep about ${kr(stress)} kr.`)

  if (r.debtFactor === null) add('info', '未填写税前收入，无法计算负债比。', 'Gross income is missing, so the debt factor is not shown.')
  else if (r.debtFactor > 4) add('warn', `负债比 ${r.debtFactor.toFixed(2)} 倍，高于 4 倍常见参考（不是拒贷判断）。`, `Debt factor ${r.debtFactor.toFixed(2)}×, above the common 4× reference (not a rejection).`)
  else if (r.debtFactor > 3.5) add('info', `负债比 ${r.debtFactor.toFixed(2)} 倍，处于 3.5–4 倍参考区间。`, `Debt factor ${r.debtFactor.toFixed(2)}×, within the 3.5–4× reference range.`)
  else add('good', `负债比 ${r.debtFactor.toFixed(2)} 倍，低于 3.5 倍参考。`, `Debt factor ${r.debtFactor.toFixed(2)}×, below the 3.5× reference.`)

  if (r.ltv > 79) add('info', `抵押 LTV ${r.ltv.toFixed(1)}%，已接近 80% 上限。`, `Mortgage LTV ${r.ltv.toFixed(1)}% is close to the 80% limit.`)
  if (s.downPayment < s.price * 0.05) add('warn', '首付低于房价 5% 的常见最低参考。', 'Down payment is below the common 5% minimum reference.')
  if (r.bankPrincipal > 0) add('info', `需要银行贷款 ${kr(r.bankPrincipal)} kr. 补足购房缺口，税后约 ${kr(r.annualBank.net)} kr. / 月。`, `A bank loan of ${kr(r.bankPrincipal)} kr. covers the gap, about ${kr(r.annualBank.net)} kr. / month after tax.`)

  const others = s.selected.filter(p => p !== product).map(p => ({ p, c: calculate(s, p, s.amounts[index]) })).filter(x => x.c.ok)
  const better = others.map(x => ({ p: x.p, d: x.c.ok ? x.c.value.disposable : -Infinity })).sort((a, b2) => b2.d - a.d)[0]
  if (better && better.d > r.disposable + 1) add('info', `同额度下 ${productNames[better.p]} 每月多结余约 ${kr(better.d - r.disposable)} kr.；较低月供常伴随更高的重置风险。`, `At this amount ${productNames[better.p]} leaves about ${kr(better.d - r.disposable)} kr. more per month; lower payments often come with more reset risk.`)

  const income = b.income
  const car = s.expenses.carPayment + s.expenses.carRunning
  if (income > 0 && car / income > 0.12) add('warn', `汽车相关支出 ${kr(car)} kr.，占税后收入 ${(car / income * 100).toFixed(0)}%。`, `Car-related costs of ${kr(car)} kr. take ${(car / income * 100).toFixed(0)}% of net income.`)
  if (s.livingMode === 'detail') {
    const fun = s.expenses.dining + s.expenses.entertainment + s.expenses.travel
    if (r.disposable < reserve && fun > 0) {
      const gap = reserve - r.disposable
      add('info', `外食、娱乐与旅行合计 ${kr(fun)} kr.；${fun >= gap ? `削减约 ${kr(gap)} kr. 即可达到储备目标` : '即使全部削减也不足以达到储备目标'}。`, `Eating out, entertainment and travel total ${kr(fun)} kr.; ${fun >= gap ? `cutting about ${kr(gap)} kr. would reach the reserve target` : 'cutting all of it would still not reach the reserve target'}.`)
    } else if (income > 0 && fun / income > 0.12) add('info', `外食、娱乐与旅行占税后收入 ${(fun / income * 100).toFixed(0)}%，是最容易调整的弹性支出。`, `Eating out, entertainment and travel take ${(fun / income * 100).toFixed(0)}% of net income — the easiest costs to flex.`)
  } else add('info', '日常消费为总额；逐项填写车、餐饮、娱乐、交通后可得到更具体的建议。', 'Living costs are a single total; itemise car, food, entertainment and transport for more specific hints.')

  if (s.income.mode === 'estimate' && s.income.gross > 0) {
    const per = s.income.gross * 0.01 * estimateIncome(s.income).marginalKeep
    add('info', `购股计划每增加 1 个百分点，税后月收入约减少 ${kr(per)} kr.（股票资产增加，非消费）。`, `Each extra share-plan point lowers net monthly income by about ${kr(per)} kr. (it becomes shares, not spending).`)
  }

  const verdict: Verdict = r.disposable < 0 || r.liquidity < 0 ? 'shortfall'
    : r.disposable < reserve || (stress !== null && stress < 0) ? 'stretched'
      : (stress !== null && stress < reserve) || (r.debtFactor !== null && r.debtFactor > 4) || (buffer !== null && buffer < 3) ? 'tight'
        : 'comfortable'
  return { verdict, insights, spending, stressCash: stress, buffer }
}
