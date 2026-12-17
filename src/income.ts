import { z } from 'zod'
import type { Txt } from './i18n'

const money = z.number().finite().min(0).max(1e9)
export const incomeSchema = z.object({
  mode: z.enum(['estimate', 'direct']),
  gross: money,
  sharePct: z.number().finite().min(0).max(15),
  pensionPct: z.number().finite().min(0).max(30),
  atp: money,
  benefits: money,
  amRate: z.number().finite().min(0).max(20),
  taxRate: z.number().finite().min(0).max(70),
  deduction: money,
  afterTaxDeductions: money,
  calibrate: z.boolean(),
  refGross: money,
  refSharePct: z.number().finite().min(0).max(100),
  refNet: money,
  directNet: money,
}).strict()
export type IncomeInput = z.infer<typeof incomeSchema>

export interface IncomeStep { label: Txt; amount: number; note?: Txt }
export interface IncomeResult { net: number; residual: number; steps: IncomeStep[]; marginalKeep: number }

export function anonymousIncome(): IncomeInput {
  return {
    mode: 'estimate', gross: 48000, sharePct: 5, pensionPct: 4, atp: 99, benefits: 0,
    amRate: 8, taxRate: 38, deduction: 5500, afterTaxDeductions: 0,
    calibrate: false, refGross: 0, refSharePct: 0, refNet: 0, directNet: 30000,
  }
}

// Salary conversion (bruttolønsordning), employee pension and ATP are deducted before AM-bidrag;
// the remaining amount is taxed at the tax-card withholding rate after the monthly deduction.
function model(i: IncomeInput, gross: number, sharePct: number) {
  const share = gross * sharePct / 100
  const pension = gross * i.pensionPct / 100
  const amBase = Math.max(0, gross - share - pension - i.atp + i.benefits)
  const am = amBase * i.amRate / 100
  const taxBase = Math.max(0, amBase - am - i.deduction)
  const aTax = taxBase * i.taxRate / 100
  const net = gross - share - pension - i.atp - am - aTax - i.afterTaxDeductions
  return { share, pension, amBase, am, taxBase, aTax, net }
}

export function estimateIncome(i: IncomeInput): IncomeResult {
  if (i.mode === 'direct') {
    return { net: i.directNet, residual: 0, marginalKeep: 1, steps: [{ label: { zh: '直接输入的税后月收入', en: 'Net monthly income entered directly' }, amount: i.directNet }] }
  }
  const m = model(i, i.gross, i.sharePct)
  const residual = i.calibrate && i.refGross > 0 ? i.refNet - model(i, i.refGross, i.refSharePct).net : 0
  const r = (n: number) => Math.round(n)
  const steps: IncomeStep[] = [
    { label: { zh: '税前月工资', en: 'Gross monthly salary' }, amount: i.gross },
    { label: { zh: `购股计划（工资转换 ${i.sharePct}%）`, en: `Share plan (salary sacrifice ${i.sharePct}%)` }, amount: -m.share,
      note: { zh: '税前扣除，形成股票资产，不是消费', en: 'Deducted before tax; becomes shares, not spending' } },
    { label: { zh: `员工养老金 ${i.pensionPct}%`, en: `Employee pension ${i.pensionPct}%` }, amount: -m.pension },
    { label: { zh: 'ATP 员工部分', en: 'ATP (employee share)' }, amount: -i.atp },
    { label: { zh: `AM-bidrag ${i.amRate}%`, en: `AM-bidrag ${i.amRate}%` }, amount: -m.am,
      note: { zh: `基数 ${r(m.amBase)}（含应税福利 ${r(i.benefits)}）`, en: `Base ${r(m.amBase)} (incl. taxable benefits ${r(i.benefits)})` } },
    { label: { zh: `A-skat ${i.taxRate}%`, en: `A-skat ${i.taxRate}%` }, amount: -m.aTax,
      note: { zh: `基数 ${r(m.taxBase)} = AM 后收入 − 月度扣除额 ${r(i.deduction)}`, en: `Base ${r(m.taxBase)} = income after AM − monthly deduction ${r(i.deduction)}` } },
    { label: { zh: '其他税后扣款', en: 'Other after-tax deductions' }, amount: -i.afterTaxDeductions },
  ]
  if (residual !== 0) steps.push({ label: { zh: '工资单校准差额', en: 'Payslip calibration difference' }, amount: residual,
    note: { zh: '参考工资单实发额与模型的固定差额', en: 'Fixed gap between the reference payslip net pay and the model' } })
  const net = m.net + residual
  steps.push({ label: { zh: '估算税后月收入', en: 'Estimated net monthly income' }, amount: net })
  const keep = (1 - i.amRate / 100) * (m.taxBase > 0 ? 1 - i.taxRate / 100 : 1)
  return { net, residual, steps, marginalKeep: keep }
}

export function netAtShare(i: IncomeInput, sharePct: number): number {
  return estimateIncome({ ...i, sharePct }).net
}
