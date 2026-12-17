import { z } from 'zod'
import type { Txt } from './i18n'

// Structural limits only, so that plans polluted by older versions can still be loaded and corrected field by field.
const num = z.number().finite().min(0).max(1e9)
export const incomeSchema = z.object({
  mode: z.enum(['estimate', 'direct']),
  gross: num,
  sharePct: num,
  pensionPct: num,
  atp: num,
  benefits: num,
  amRate: num,
  taxRate: num,
  deduction: num,
  afterTaxDeductions: num,
  calibrate: z.boolean(),
  refGross: num,
  refSharePct: num,
  refNet: num,
  directNet: num,
}).strict()
export type IncomeInput = z.infer<typeof incomeSchema>
export type IncomeField = keyof IncomeInput

export interface IncomeStep { label: Txt; amount: number; note?: Txt }
export type IncomeBasis = 'direct' | 'actual' | 'anchored' | 'model'
export interface IncomeIssue { level: 'error' | 'warn'; text: Txt; field?: IncomeField }
export interface IncomeResult { net: number; residual: number; steps: IncomeStep[]; marginalKeep: number; basis: IncomeBasis; issues: IncomeIssue[] }

export function anonymousIncome(): IncomeInput {
  return {
    mode: 'estimate', gross: 48000, sharePct: 5, pensionPct: 4, atp: 99, benefits: 0,
    amRate: 8, taxRate: 38, deduction: 5500, afterTaxDeductions: 0,
    calibrate: false, refGross: 0, refSharePct: 0, refNet: 0, directNet: 30000,
  }
}

export const incomeLabels: Partial<Record<IncomeField, Txt>> = {
  gross: { zh: '税前月工资', en: 'Gross monthly salary' },
  sharePct: { zh: '购股计划比例', en: 'Share plan rate' },
  pensionPct: { zh: '员工养老金比例', en: 'Employee pension' },
  amRate: { zh: 'AM-bidrag 比例', en: 'AM-bidrag rate' },
  taxRate: { zh: '扣税比例 / Trækprocent', en: 'Withholding rate / Trækprocent' },
  refSharePct: { zh: '参考工资单：购股比例', en: 'Reference payslip: share plan' },
  refNet: { zh: '参考工资单：实发金额', en: 'Reference payslip: net pay' },
}
export const incomeLimits: Partial<Record<IncomeField, number>> = { sharePct: 15, pensionPct: 30, amRate: 20, taxRate: 70, refSharePct: 100 }

/** Field-level problems that block calculation in estimate mode. Direct mode only needs the entered net amount. */
export function incomeProblems(i: IncomeInput): IncomeIssue[] {
  if (i.mode === 'direct') return []
  const out: IncomeIssue[] = []
  for (const [field, max] of Object.entries(incomeLimits) as [IncomeField, number][]) {
    if (field === 'refSharePct' && !i.calibrate) continue
    const v = i[field] as number
    if (v > max) {
      const label = incomeLabels[field]!
      const hint = field === 'taxRate'
        ? { zh: '这通常是旧版本由 A-skat 反推出的错误值；请按税卡（skattekort）填写。', en: 'This usually comes from an older version deriving it from A-skat; use the rate on your tax card (skattekort).' }
        : { zh: '请按工资单更正。', en: 'Correct it from your payslip.' }
      out.push({ level: 'error', field, text: {
        zh: `${label.zh}为 ${Math.round(v * 100) / 100}%，超出 0–${max}%。${hint.zh}`,
        en: `${label.en} is ${Math.round(v * 100) / 100}%, outside 0–${max}%. ${hint.en}`,
      } })
    }
  }
  if (out.length) return out
  return estimateIncome(i).issues.filter(x => x.level === 'error')
}

// Salary conversion (bruttolønsordning), employee pension and ATP are deducted before AM-bidrag;
// the remaining amount is taxed at the tax-card withholding rate after the monthly deduction.
function model(i: IncomeInput, gross: number, sharePct: number) {
  const share = gross * sharePct / 100
  const pension = gross * i.pensionPct / 100
  // ATP is a payroll contribution; without salary there is nothing to withhold it from.
  const atp = gross > 0 ? i.atp : 0
  const amBase = Math.max(0, gross - share - pension - atp + i.benefits)
  const am = amBase * i.amRate / 100
  const taxBase = Math.max(0, amBase - am - i.deduction)
  const aTax = taxBase * i.taxRate / 100
  const net = gross - share - pension - atp - am - aTax - i.afterTaxDeductions
  return { share, pension, atp, amBase, am, taxBase, aTax, net }
}

const pctText = (n: number) => `${Math.round(n * 100) / 100}%`
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6
// A reference gap above this share of the reference gross means the payslip values contradict each other.
export const maxResidualShare = 0.1

export function estimateIncome(i: IncomeInput): IncomeResult {
  if (i.mode === 'direct') {
    return { net: i.directNet, residual: 0, marginalKeep: 1, basis: 'direct', issues: [], steps: [{ label: { zh: '直接输入的税后月收入', en: 'Net monthly income entered directly' }, amount: i.directNet }] }
  }
  const m = model(i, i.gross, i.sharePct)
  const anchored = i.calibrate && i.refGross > 0 && i.refNet > 0
  const residual = anchored ? i.refNet - model(i, i.refGross, i.refSharePct).net : 0
  const actual = anchored && same(i.gross, i.refGross) && same(i.sharePct, i.refSharePct)
  const basis: IncomeBasis = actual ? 'actual' : anchored ? 'anchored' : 'model'
  const issues: IncomeIssue[] = []
  if (anchored && Math.abs(residual) > i.refGross * maxResidualShare) {
    issues.push({ level: 'error', field: 'refNet', text: {
      zh: `工资单参照与模型相差 ${Math.round(residual)} kr.（超过税前工资的 10%）：工资单数字可能读成了累计列或相互矛盾。请核对参照工资单的税前、购股比例和实发，或改用直接输入税后。`,
      en: `The payslip reference differs from the model by ${Math.round(residual)} kr. (over 10% of gross): the payslip values may be year-to-date figures or contradict each other. Check the reference gross, share rate and net pay, or enter net income directly.`,
    } })
  }
  const r = (n: number) => Math.round(n)
  const steps: IncomeStep[] = [
    { label: { zh: '税前月工资', en: 'Gross monthly salary' }, amount: i.gross },
    { label: { zh: `购股计划（工资转换 ${pctText(i.sharePct)}）`, en: `Share plan (salary sacrifice ${pctText(i.sharePct)})` }, amount: -m.share,
      note: { zh: '税前扣除，形成股票资产，不是消费', en: 'Deducted before tax; becomes shares, not spending' } },
    { label: { zh: `员工养老金 ${pctText(i.pensionPct)}`, en: `Employee pension ${pctText(i.pensionPct)}` }, amount: -m.pension },
    { label: { zh: 'ATP 员工部分', en: 'ATP (employee share)' }, amount: -m.atp },
    { label: { zh: `AM-bidrag ${pctText(i.amRate)}`, en: `AM-bidrag ${pctText(i.amRate)}` }, amount: -m.am,
      note: { zh: `基数 ${r(m.amBase)}（含应税福利 ${r(i.benefits)}）`, en: `Base ${r(m.amBase)} (incl. taxable benefits ${r(i.benefits)})` } },
    { label: { zh: `A-skat ${pctText(i.taxRate)}`, en: `A-skat ${pctText(i.taxRate)}` }, amount: -m.aTax,
      note: { zh: `基数 ${r(m.taxBase)} = AM 后收入 − 月度扣除额 ${r(i.deduction)}`, en: `Base ${r(m.taxBase)} = income after AM − monthly deduction ${r(i.deduction)}` } },
    { label: { zh: '其他税后扣款', en: 'Other after-tax deductions' }, amount: -i.afterTaxDeductions },
  ]
  if (anchored && Math.abs(residual) >= 0.005) steps.push({ label: { zh: '工资单参照差额', en: 'Payslip reference difference' }, amount: residual,
    note: { zh: '参照工资单实发与模型的固定差额', en: 'Fixed gap between the reference payslip net pay and the model' } })
  // The confirmed payslip net pay is used exactly (to the øre) at the payslip's own salary and share rate.
  const net = actual ? i.refNet : m.net + residual
  if (!Number.isFinite(net) || net < 0) {
    issues.push({ level: 'error', field: 'gross', text: { zh: '税后收入估算为负数或无效，不会计入预算。请核对工资单数字或改用直接输入税后。', en: 'The net income estimate is negative or invalid and is not used in the budget. Check the payslip values or enter net income directly.' } })
  } else if (i.gross > 0 && net > i.gross + i.benefits + 0.005) {
    issues.push({ level: 'warn', field: 'gross', text: { zh: '税后收入高于税前工资，请核对。', en: 'Net income is higher than gross salary; please check.' } })
  }
  steps.push({ label: actual ? { zh: '工资单实发（已确认）', en: 'Payslip net pay (confirmed)' } : { zh: '估算税后月收入', en: 'Estimated net monthly income' }, amount: net })
  const keep = (1 - i.amRate / 100) * (m.taxBase > 0 ? 1 - i.taxRate / 100 : 1)
  return { net, residual, steps, marginalKeep: keep, basis, issues }
}

export function netAtShare(i: IncomeInput, sharePct: number): number {
  return estimateIncome({ ...i, sharePct }).net
}
