import type { IncomeInput } from './income'
import type { Txt } from './i18n'

export const payslipFields = ['gross', 'share', 'pension', 'atp', 'benefits', 'am', 'aTax', 'taxRate', 'deduction', 'net'] as const
export type PayslipField = typeof payslipFields[number]
export const payslipLabels: Record<PayslipField, Txt> = {
  gross: { zh: '税前月工资 / Månedsløn', en: 'Gross monthly salary / Månedsløn' },
  share: { zh: '购股扣款 / Medarbejderaktier', en: 'Share plan deduction / Medarbejderaktier' },
  pension: { zh: '员工养老金 / Egen pension', en: 'Employee pension / Egen pension' },
  atp: { zh: 'ATP', en: 'ATP' },
  benefits: { zh: '应税福利 / Personalegoder', en: 'Taxable benefits / Personalegoder' },
  am: { zh: 'AM-bidrag', en: 'AM-bidrag' },
  aTax: { zh: 'A-skat', en: 'A-skat' },
  taxRate: { zh: '扣税比例 / Trækprocent', en: 'Withholding rate / Trækprocent' },
  deduction: { zh: '月度扣除额 / Fradrag', en: 'Monthly deduction / Fradrag' },
  net: { zh: '实发 / Til udbetaling', en: 'Net pay / Til udbetaling' },
}
export interface Found { value: number; line: string }
export type PayslipResult = Partial<Record<PayslipField, Found>>

const patterns: [PayslipField, RegExp][] = [
  ['taxRate', /tr[æa]k\s*(?:pct|procent|%)|tr[æa]kprocent|skatteprocent/i],
  ['deduction', /(?:m[åa]neds)?fradrag(?!.*(?:pension|atp))/i],
  ['aTax', /\ba[- ]?skat\b/i],
  ['am', /\bam[- ]?bidrag\b|arbejdsmarkedsbidrag/i],
  ['atp', /\batp\b/i],
  ['share', /medarbejderaktie|aktieordning|aktie|share\s*plan|bruttol[øo]nsordning/i],
  ['pension', /(?:egen|medarb\w*|eget)\s*(?:andel\s*)?pension|pension.*(?:egen|medarb)/i],
  ['benefits', /personalegode|fri\s*(?:telefon|bil|internet)|skattepligtig\s*gode/i],
  ['net', /til\s*udbetaling|udbetalt|nettol[øo]n|net\s*pay/i],
  ['gross', /m[åa]nedsl[øo]n|grundl[øo]n|basisl[øo]n|fast\s*l[øo]n|gage|base\s*salary|^\s*l[øo]n\b/i],
]

const amountRe = /-?\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|-?\d+,\d{1,2}|-?\d{1,3}(?:,\d{3})+\.\d{2}|-?\d+\.\d{2}|-?\d{3,}/g

export function parseAmount(token: string): number | null {
  let t = token.replace(/\s/g, '')
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else if (/\.\d{2}$/.test(t) && t.includes(',')) t = t.replace(/,/g, '')
  else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  const n = Math.abs(Number(t))
  return Number.isFinite(n) ? n : null
}

function lastAmount(line: string): number | null {
  const all = line.match(amountRe)
  if (!all) return null
  for (let k = all.length - 1; k >= 0; k--) {
    const n = parseAmount(all[k])
    if (n !== null && n > 0) return n
  }
  return null
}

function percentIn(line: string): number | null {
  const m = line.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/) ?? line.match(/(?:pct|procent)\D{0,6}(\d{1,2}(?:[.,]\d{1,2})?)/i)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  return n > 0 && n < 70 ? n : null
}

export function parsePayslip(text: string): PayslipResult {
  const out: PayslipResult = {}
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 400)
  for (const line of lines) {
    for (const [field, re] of patterns) {
      if (out[field] || !re.test(line)) continue
      const value = field === 'taxRate' ? percentIn(line) : lastAmount(line)
      if (value !== null) { out[field] = { value, line: line.slice(0, 120) }; break }
    }
  }
  return out
}

export interface PresetDraft { patch: Partial<IncomeInput>; warnings: Txt[] }

export function toIncomePatch(v: Partial<Record<PayslipField, number>>): PresetDraft {
  const warnings: Txt[] = []
  const patch: Partial<IncomeInput> = { mode: 'estimate' }
  const gross = v.gross
  if (gross && gross > 0) {
    patch.gross = gross
    if (v.share !== undefined) {
      const sp = v.share / gross * 100
      if (sp > 15) warnings.push({ zh: `工资单购股比例约 ${sp.toFixed(1)}%，超过 0–15% 可调范围；仅作为校准参考，新比例请自行选择。`, en: `The payslip share deduction is about ${sp.toFixed(1)}%, above the 0–15% range; it is used only as a calibration reference.` })
      patch.sharePct = Math.min(15, Math.round(sp * 10) / 10)
      patch.refSharePct = Math.min(100, sp)
    }
    if (v.pension !== undefined) patch.pensionPct = Math.min(30, Math.round(v.pension / gross * 1000) / 10)
  } else warnings.push({ zh: '未识别到税前工资，请手动填写。', en: 'Gross salary was not recognised; enter it manually.' })
  if (v.atp !== undefined) patch.atp = v.atp
  if (v.benefits !== undefined) patch.benefits = v.benefits
  if (v.deduction !== undefined) patch.deduction = v.deduction
  if (v.taxRate !== undefined) patch.taxRate = v.taxRate
  else if (gross && v.aTax !== undefined && v.am !== undefined && v.deduction !== undefined) {
    const amBase = gross - (v.share ?? 0) - (v.pension ?? 0) - (v.atp ?? 0) + (v.benefits ?? 0)
    const base = amBase - v.am - v.deduction
    if (base > 0) {
      patch.taxRate = Math.round(v.aTax / base * 1000) / 10
      warnings.push({ zh: '扣税比例由 A-skat 反推，请与税卡核对。', en: 'The withholding rate was derived from A-skat; check it against your tax card.' })
    }
  } else warnings.push({ zh: '未识别扣税比例，请按税卡（skattekort）填写。', en: 'Withholding rate not recognised; use the rate on your tax card (skattekort).' })
  if (gross && v.net !== undefined) {
    patch.calibrate = true
    patch.refGross = gross
    patch.refNet = v.net
    if (patch.refSharePct === undefined) patch.refSharePct = 0
  } else warnings.push({ zh: '未识别实发金额，无法自动校准。', en: 'Net pay not recognised, so automatic calibration is off.' })
  return { patch, warnings }
}
