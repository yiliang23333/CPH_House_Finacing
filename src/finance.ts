import { budgetKeys, productNames, scenarioSchema, type LoanInput, type Product, type Scenario } from './model'
import { estimateIncome } from './income'
import { trMsg, type Lang } from './i18n'

export interface Payment {
  month: number
  opening: number
  interest: number
  principal: number
  contribution: number
  gross: number
  tax: number
  net: number
  balance: number
  rate: number
}
export interface Result {
  product: Product
  amount: number
  principal: number
  bondLoss: number
  fees: number
  cashUpfront: number
  liquidity: number
  bankPrincipal: number
  ltv: number
  nominalLtv: number
  debtFactor: number | null
  baseBidrag: number
  ioBidrag: number
  schedule: Payment[]
  bankSchedule: Payment[]
  first: Payment
  annual: Payment
  annualBank: Payment
  disposable: number
  available: number
  equity: number
  warnings: string[]
}
export type Calculation = { ok: true; value: Result } | { ok: false; errors: string[] }
export const paymentKeys = ['opening', 'interest', 'principal', 'contribution', 'gross', 'tax', 'net', 'balance', 'rate'] as const

export function annuity(principal: number, annualRate: number, months: number): number {
  if (!Number.isFinite(principal) || !Number.isFinite(annualRate) || months <= 0 || !Number.isFinite(months)) throw new Error('无效的摊还参数')
  const r = annualRate / 1200
  return r === 0 ? principal / months : principal * r / -Math.expm1(-months * Math.log1p(r))
}

export function budget(s: Scenario) {
  const sum = (keys: readonly (keyof Scenario['expenses'])[]) => keys.reduce((a, k) => a + s.expenses[k], 0)
  return {
    income: estimateIncome(s.income).net + s.additionalNet,
    grossIncome: s.income.gross + s.otherGross,
    housing: s.housingMode === 'total' ? s.housingTotal : sum(budgetKeys.housing),
    living: s.livingMode === 'total' ? s.livingTotal : sum(budgetKeys.living),
    fixed: sum(budgetKeys.fixed),
  }
}

// Band placement is fixed at origination; the weighted rate applies to the declining loan balance.
export function weightedRate(principal: number, property: number, bands: readonly number[]) {
  const widths = [0.4, 0.2, 0.2]
  let remaining = principal
  let cost = 0
  for (let i = 0; i < widths.length; i++) {
    const portion = Math.min(remaining, property * widths[i])
    cost += portion * bands[i]
    remaining -= portion
  }
  if (remaining > 0.01) throw new Error('贷款超出已核验的 80% 分段范围')
  return cost / principal
}

function contributionRates(s: Scenario, l: LoanInput, collateralValue: number): { base: number; io: number } {
  if (l.bidragMode === 'missing') throw new Error('需要已核验 bidrag：请在贷款参数中输入并核对价目表')
  if (l.kind !== 'demo' && (!l.bidragChecked || !/^\d{4}-\d{2}-\d{2}$/.test(l.bidragAsOf) || !l.bidragSource)) {
    throw new Error('需要已核验 bidrag：请填写核验日期、来源并确认')
  }
  if (l.kind !== 'demo' && Date.parse(l.bidragAsOf) > Date.now()) throw new Error('Bidrag 价目表尚未生效，请核对日期')
  let base: number
  if (l.bidragMode === 'flat') {
    if (l.bidragFlat === null) throw new Error('需要已核验 bidrag：缺少综合费率')
    base = l.bidragFlat
  } else {
    if (l.bands.some(b => b === null)) throw new Error('需要已核验 bidrag：三个 LTV 分段均须填写')
    base = weightedRate(collateralValue, s.valuation, l.bands.map(b => b ?? 0))
  }
  if (s.paymentsPerYear === 4) {
    if (s.quarterlyExtra === null) throw new Error('请核验季付的 bidrag 年费率附加值')
    base += s.quarterlyExtra
  }
  if (s.ioYears === 0) return { base, io: 0 }
  if (l.ioLow === null || l.ioHigh === null) throw new Error('需要已核验先息后本附加费：0–60% 与 60–80%')
  const low = Math.min(collateralValue, s.valuation * 0.6)
  return { base, io: (low * l.ioLow + (collateralValue - low) * l.ioHigh) / collateralValue }
}

export function makeSchedule(
  principal: number, rate: number, months: number, ioMonths: number,
  bidrag: number, ioBidrag: number, taxFactor: number, paymentsPerYear = 12,
  resetAfter = Infinity, resetRate = rate,
): Payment[] {
  const rows: Payment[] = []
  let balance = principal
  const step = 12 / paymentsPerYear
  const periods = months / step
  for (let period = 0; period < periods; period++) {
    const month = period * step + 1
    const currentRate = month > resetAfter ? resetRate : rate
    const opening = balance
    const interest = opening * currentRate / 100 / paymentsPerYear
    const io = month <= ioMonths
    const installment = io ? interest : annuity(opening, currentRate * step, periods - period)
    const repayment = io ? 0 : Math.min(opening, Math.max(0, installment - interest))
    const contribution = opening * (bidrag + (io ? ioBidrag : 0)) / 100 / paymentsPerYear
    balance = Math.max(0, opening - repayment)
    const tax = (interest + contribution) * taxFactor / 100
    // Quarterly actual payments are represented by monthly accrual equivalents, not debit dates.
    for (let offset = 0; offset < step; offset++) {
      rows.push({
        month: month + offset, opening,
        interest: interest / step, principal: repayment / step, contribution: contribution / step,
        gross: (interest + repayment + contribution) / step,
        tax: tax / step, net: (interest + repayment + contribution - tax) / step,
        balance: offset === step - 1 ? balance : opening, rate: currentRate,
      })
    }
  }
  return rows
}

export function average(rows: Payment[]): Payment {
  if (!rows.length) throw new Error('没有可汇总的付款计划')
  const result = { ...rows[0] }
  for (const k of paymentKeys) result[k] = rows.reduce((a, r) => a + r[k], 0) / rows.length
  return result
}

export function calculate(input: Scenario, product: Product, amount: number, stress = 0): Calculation {
  const checked = scenarioSchema.safeParse(input)
  if (!checked.success || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(stress) || stress < 0 || stress > 3) {
    return { ok: false, errors: checked.success ? ['贷款金额或压力测试参数无效'] : checked.error.issues.map(i => i.message) }
  }
  const s = checked.data
  const l = s.loans[product]
  if (s.bankMode === 'none' && amount + s.downPayment < s.price) {
    return { ok: false, errors: [`存在 ${Math.ceil(s.price - amount - s.downPayment)} kr. 未融资购房缺口：请启用银行贷款、增加首付或调整净贷款。`] }
  }
  if (s.paymentsPerYear === 4 && product !== 'fixed' && l.resetAfterMonths % 3 !== 0) {
    return { ok: false, errors: ['季付情景的下一次重置须设在完整季度之后（3 的倍数月）'] }
  }
  const q = product === 'fixed' ? l.bondPrice / 100 : 1
  const financeFees = s.financeFees ? s.setupFee + s.registrationFee : 0
  const principal = (amount + financeFees) / (q * (1 - (s.financeFees ? s.settlementPct / 100 : 0)))
  const collateralValue = principal * q
  const ltv = collateralValue / s.valuation * 100
  if (ltv > 80 + 1e-8) return { ok: false, errors: [`LTV ${ltv.toFixed(2)}% 超过自住房 80% 上限；须减少净贷款或增加首付。融资费用也占用额度。`] }
  let rates: { base: number; io: number }
  try { rates = contributionRates(s, l, collateralValue) }
  catch (error) { return { ok: false, errors: [error instanceof Error ? error.message : 'Bidrag 无法核验'] } }
  const fees = s.setupFee + s.registrationFee + principal * q * s.settlementPct / 100
  const bankPrincipal = s.bankMode === 'auto' ? Math.max(0, s.price - s.downPayment - amount) : 0
  const cashUpfront = s.downPayment + s.transactionFee + (s.financeFees ? 0 : fees) + (bankPrincipal > 0 ? s.bankFee : 0)
  const tax = s.taxAlreadyIncluded ? 0 : s.taxRelief
  const schedule = makeSchedule(principal, l.rate, s.years * 12, s.ioYears * 12, rates.base, rates.io, tax, s.paymentsPerYear,
    product === 'fixed' ? Infinity : l.resetAfterMonths, (l.resetRate ?? l.rate) + (product === 'fixed' ? 0 : stress))
  const bankSchedule = makeSchedule(bankPrincipal, s.bankRate, s.bankYears * 12, 0, 0, 0, tax)
  const annual = average(schedule.slice(0, 12))
  const annualBank = average(bankSchedule.slice(0, 12))
  const b = budget(s)
  const available = b.income - annual.net - annualBank.net - b.housing - b.fixed
  const warnings: string[] = []
  if (s.demo || l.kind === 'demo') warnings.push('匿名演示费率，非 RD 报价或已核验 bidrag；不可据此作购房决定。')
  if (l.kind === 'forecast') warnings.push('使用预测情景，不是当前可执行报价。')
  if (l.kind === 'historical') warnings.push('使用历史数据，不是当前报价。')
  if (s.downPayment < s.price * 0.05) warnings.push('首付低于房价 5% 的常见最低参考；此工具不判断能否获批。')
  if (s.downPayment > s.price) warnings.push('首付大于房价，请核对输入。')
  if (s.downPayment + amount > s.price) warnings.push('首付与净贷款超过房价；超出款项未计为收入或额外可用现金。')
  if (cashUpfront > s.liquidSavings) warnings.push('可动用现金不足以覆盖首付和已填一次性费用。')
  if (!s.setupFee || !s.registrationFee || !s.transactionFee) warnings.push('部分一次性费用为零：请填真实设立费、登记税费及交易费用，不能视为免费。')
  if (s.paymentsPerYear === 4) warnings.push('季付按季度摊还，展示月均计提值；实际每季度一次扣款。重置月份应与季度起始对齐。')
  if (available - b.living < s.reserve) warnings.push('消费后现金结余低于设置的最低月度储备。')
  if (!b.grossIncome) warnings.push('税前家庭收入未填写，无法计算负债比。')
  return { ok: true, value: {
    product, amount, principal, fees, bondLoss: principal * (1 - q), cashUpfront,
    liquidity: s.liquidSavings - cashUpfront, bankPrincipal, ltv, nominalLtv: principal / s.valuation * 100,
    debtFactor: b.grossIncome > 0 ? (principal + bankPrincipal + s.existingDebt + s.unusedCredit) / (b.grossIncome * 12) : null,
    baseBidrag: rates.base, ioBidrag: rates.io, schedule, bankSchedule, first: schedule[0],
    annual, annualBank, available, disposable: available - b.living,
    equity: (annual.principal + annualBank.principal) * 12, warnings,
  } }
}

export function windowCash(s: Scenario, r: Result, start: number) {
  const zero = { ...r.first, gross: 0, net: 0, principal: 0, contribution: 0, interest: 0, tax: 0, balance: 0 }
  const mortgageRows = r.schedule.slice(start, start + 12)
  const mortgage = average([...mortgageRows, ...Array.from({ length: 12 - mortgageRows.length }, () => zero)])
  const bank = r.bankSchedule.slice(start, start + 12)
  const bankAverage = bank.length ? average([...bank, ...Array.from({ length: 12 - bank.length }, () => zero)]) : zero
  const b = budget(s)
  return { mortgage, bank: bankAverage, cash: b.income - mortgage.net - bankAverage.net - b.housing - b.living - b.fixed }
}

const csv = (s: string | number) => `"${String(s).replaceAll('"', '""')}"`
export function comparisonCsv(s: Scenario, lang: Lang = 'zh') {
  const en = lang === 'en'
  const head = en
    ? ['Product', 'Net loan DKK', 'Status', 'Mortgage principal', 'Bank loan', 'Year-1 avg mortgage gross / month', 'Year-1 avg mortgage net / month', 'Year-1 avg bank net / month', 'Monthly cash after spending', 'LTV %', 'Debt factor', 'Upfront cash need', 'Rate type', 'Rate date', 'Bidrag date', 'Warnings']
    : ['产品', '净贷款 DKK', '状态', '抵押本金', '银行贷款', '首年平均抵押税前月供', '首年平均抵押税后月供', '首年平均银行税后月供', '月度现金结余', 'LTV %', '负债比', '一次性现金需求', '利率性质', '利率日期', 'bidrag 日期', '警告']
  const rows: (string | number)[][] = [head]
  const status = s.demo ? (en ? 'Anonymous demo' : '匿名演示') : (en ? 'Reference estimate' : '参考估算')
  const sep = en ? '; ' : '；'
  for (const p of s.selected) for (const amount of s.amounts) {
    const r = calculate(s, p, amount)
    rows.push(r.ok ? [productNames[p], amount, status, r.value.principal, r.value.bankPrincipal, r.value.annual.gross,
      r.value.annual.net, r.value.annualBank.net, r.value.disposable, r.value.ltv, r.value.debtFactor ?? '', r.value.cashUpfront, s.loans[p].kind,
      s.loans[p].asOf, s.loans[p].bidragAsOf, r.value.warnings.map(w => trMsg(w, lang)).join(sep)] : [productNames[p], amount, r.errors.map(e => trMsg(e, lang)).join(sep)])
  }
  return '\uFEFF' + rows.map(row => row.map(csv).join(',')).join('\r\n')
}

export function scheduleCsv(r: Result, lang: Lang = 'zh') {
  const head = lang === 'en'
    ? ['Month', 'Opening principal', 'Interest', 'Repayment', 'Bidrag', 'Gross', 'Estimated tax relief', 'Net', 'Remaining principal']
    : ['月份', '期初本金', '利息', '还本', 'bidrag', '税前', '税收估计抵减', '税后', '剩余本金']
  return '\uFEFF' + [head,
    ...r.schedule.map(row => [row.month, row.opening, row.interest, row.principal, row.contribution, row.gross, row.tax, row.net, row.balance])]
    .map(row => row.map(csv).join(',')).join('\r\n')
}
