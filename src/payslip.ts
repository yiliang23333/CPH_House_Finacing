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

/** A recognised word or PDF text item in page coordinates (y grows downwards). */
export interface Box { text: string; x0: number; x1: number; y0: number; y1: number }
export interface Row { text: string; spans?: { start: number; end: number; x0: number; x1: number }[] }
export interface Found { value: number; negative: boolean; line: string; alternatives: number[]; fromTotals: boolean }
export type PayslipResult = Partial<Record<PayslipField, Found>>

export function rowsFromBoxes(boxes: Box[]): Row[] {
  const items = boxes.filter(b => b.text.trim() && Number.isFinite(b.x0 + b.x1 + b.y0 + b.y1))
  if (!items.length) return []
  const heights = items.map(b => Math.max(1, b.y1 - b.y0)).sort((a, b) => a - b)
  const tol = heights[Math.floor(heights.length / 2)] * 0.55
  const sorted = [...items].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1))
  const groups: { y: number; items: Box[] }[] = []
  for (const b of sorted) {
    const y = (b.y0 + b.y1) / 2
    const g = groups[groups.length - 1]
    if (g && Math.abs(y - g.y) <= tol) { g.items.push(b); g.y = (g.y * (g.items.length - 1) + y) / g.items.length }
    else groups.push({ y, items: [b] })
  }
  return groups.map(g => {
    let text = ''
    const spans: NonNullable<Row['spans']> = []
    for (const b of g.items.sort((a, c) => a.x0 - c.x0)) {
      if (text) text += ' '
      const t = b.text.trim().replace(/\s+/g, ' ')
      spans.push({ start: text.length, end: text.length + t.length, x0: b.x0, x1: b.x1 })
      text += t
    }
    return { text, spans }
  })
}

export function rowsFromText(text: string): Row[] {
  return text.split(/\r?\n/).map(l => ({ text: l.replace(/\s+/g, ' ').trim() })).filter(r => r.text)
}

interface Num { value: number; negative: boolean; percent: boolean; money: boolean; start: number; end: number }

const minus = '-\u2212\u2013'
const numberRe = new RegExp(
  `(?<![\\d.,])([${minus}(])?\\s?(` +
  '\\d{1,3}(?:\\.\\d{3})+,\\d{2}(?!\\d)' + // 12.345,67
  '|\\d+,\\d{2}(?!\\d)' + // 12345,67
  '|\\d{1,3}(?:,\\d{3})+\\.\\d{2}(?!\\d)' + // 12,345.67
  '|\\d{1,3}(?:\\.\\d{3})+(?![\\d,])' + // 12.345
  '|\\d+\\.\\d{2}(?!\\d)' + // 12345.67
  '|\\d+(?:,\\d)?(?![\\d.,])' + // 37 or 37,5
  `)([${minus})])?(\\s?%)?`, 'g')
const dateRe = /\b\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\.\d{1,2}\s*[-\u2013]\s*\d{1,2}\.\d{1,2}\b/g

/** Parse one amount token in Danish or international notation; returns the absolute value. */
export function parseAmount(token: string): number | null {
  const t = token.replace(/[\s\u2212\u2013()+-]/g, '')
  let n: number
  if (/^\d{1,3}(\.\d{3})+,\d{2}$|^\d+,\d{1,2}$/.test(t)) n = Number(t.replace(/\./g, '').replace(',', '.'))
  else if (/^\d{1,3}(,\d{3})+\.\d{2}$/.test(t)) n = Number(t.replace(/,/g, ''))
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) n = Number(t.replace(/\./g, ''))
  else if (/^\d+(\.\d{1,2})?$/.test(t)) n = Number(t)
  else return null
  return Number.isFinite(n) ? n : null
}

function numbersIn(text: string): Num[] {
  const dates = [...text.matchAll(dateRe)].map(m => [m.index, m.index + m[0].length])
  const out: Num[] = []
  for (const m of text.matchAll(numberRe)) {
    const start = m.index + (m[1] ? 0 : m[0].indexOf(m[2]))
    const end = m.index + m[0].length
    if (dates.some(([a, b]) => start < b && end > a)) continue
    const raw = m[2]
    const value = parseAmount(raw)
    if (value === null) continue
    const plain = /^\d+$/.test(raw)
    // Plain integers that look like years, IDs or account numbers are never amounts.
    if (plain && (raw.length >= 6 || (raw.length === 4 && value >= 1990 && value <= 2100))) continue
    const open = m[1] === '('
    out.push({
      value, percent: !!m[4], start, end,
      negative: (!!m[1] && !open) || (!!m[3] && m[3] !== ')') || (open && m[3] === ')'),
      money: /[.,]/.test(raw),
    })
  }
  return out
}

type Rule = { field: PayslipField; re: RegExp; rank: number; exclude?: RegExp; context?: number }
const rules: Rule[] = [
  { field: 'taxRate', re: /tr[æa]k\s*(?:pct|procent|%)|tr[æa]kprocent|skatteprocent|withholding rate/gi, rank: 2 },
  { field: 'deduction', re: /(?:m[åa]neds|personligt?\s*|skattekort\s*)?fradrag(?:\s*pr\.?\s*m[åa]ned)?|monthly deduction/gi, rank: 2, exclude: /pension|atp|(?:^|[\s/])[åa]r(?:s|et)?(?=[\s/:.]|$)|[åa]rs\w*fradrag|anvendt|i alt|akkumul/i, context: 14 },
  { field: 'aTax', re: /\ba[- ]?skat\b|income tax/gi, rank: 2, exclude: /pligtig|grundlag|indkomst/i },
  { field: 'am', re: /\bam[- ]?bidrag\b|arbejdsmarkedsbidrag/gi, rank: 2, exclude: /pligtig|grundlag|indkomst/i },
  { field: 'atp', re: /\batp\b/gi, rank: 2, exclude: /timer|pligtig|arbejdsgiver|firma/i },
  { field: 'share', re: /medarbejderaktie\w*|aktieordning|aktiek[øo]b|aktieopsparing|share\s*plan|espp|aktier?\b/gi, rank: 2, exclude: /v[æa]rdi|gevinst|avance|skattepligtig/i },
  { field: 'pension', re: /(?:egen|eget|medarb\w*|employee)\s*(?:andel\s*|bidrag\s*)?pension\w*|pension\w*\s*(?:-\s*)?(?:egen|eget|medarb\w*|employee)\w*/gi, rank: 2, exclude: /arbejdsgiver|firma|employer/i },
  { field: 'benefits', re: /personalegode\w*|fri\s*(?:telefon|bil|internet|avis)|skattepligtig\w*\s*gode\w*|taxable benefit/gi, rank: 2 },
  { field: 'net', re: /til\s*udbetaling|udbetaling\s*til|nettol[øo]n|nettoudbetaling|overf[øo]rt(?:\s*til)?|til\s*disposition|nemkonto|net\s*pay|take[- ]home/gi, rank: 2 },
  { field: 'net', re: /udbetal(?:t|ing)\b|netto\b/gi, rank: 1, exclude: /dato|ferie|date/i },
  { field: 'gross', re: /m[åa]nedsl[øo]n|grundl[øo]n|basisl[øo]n|fast\s*l[øo]n|gage|base\s*salary|monthly salary/gi, rank: 2 },
  { field: 'gross', re: /bruttol[øo]n(?!sordning)|^\s*(?:\d+\s+)?l[øo]n\b/gi, rank: 1, exclude: /i alt|periode/i },
]
const amountHeader = /bel[øo]b|\bbelob\b|\bamount\b|\bperiode\b(?=.*(?:hidtil|[åa]r til dato))/i
const totalsWords = /hidtil(?:\s*i\s*[åa]r)?|[åa]r\s*til\s*dato|[åa]td\b|\bytd\b|akkumuler\w*|saldi\b|year\s*to\s*date|i\s*[åa]r\b/i

interface Candidate { field: PayslipField; value: number; negative: boolean; rank: number; line: string; fromTotals: boolean; order: number }

/**
 * Parse payslip rows. Amount columns are chosen from the "Beløb" header position when available;
 * a year-to-date column (hidtil / år til dato / akkumuleret) is never used as the monthly amount.
 */
export function parsePayslipRows(rows: Row[]): PayslipResult {
  let amountX: number | null = null
  let totalsX: number | null = null
  let totalsColumn = false
  let totalsSection = false
  const candidates: Candidate[] = []
  rows.slice(0, 600).forEach((row, order) => {
    const text = row.text
    const nums = numbersIn(text)
    const hasMoney = nums.some(n => n.money)
    const xOf = (start: number, end: number) => {
      const spans = row.spans?.filter(s => s.start < end && s.end > start)
      return spans?.length ? { x0: Math.min(...spans.map(s => s.x0)), x1: Math.max(...spans.map(s => s.x1)) } : null
    }
    const tm = text.match(totalsWords)
    const belIndex = text.search(/bel[øo]b|belob|amount|periode/i)
    const isHeader = !hasMoney && amountHeader.test(text) &&
      (/tekst|antal|sats|l[øo]nart|beskrivelse|description/i.test(text) || (tm?.index !== undefined && tm.index > belIndex))
    if (isHeader) {
      const ax = belIndex >= 0 ? xOf(belIndex, belIndex + 5) : null
      if (ax) amountX = ax.x1
      if (tm?.index !== undefined) { totalsColumn = true; const tx = xOf(tm.index, tm.index + tm[0].length); if (tx) totalsX = tx.x1 }
      return
    }
    if (!hasMoney && totalsWords.test(text) && !rules.some(r => { r.re.lastIndex = 0; return r.re.test(text) })) { totalsSection = true; return }
    const hits: { rule: Rule; index: number; end: number }[] = []
    for (const rule of rules) {
      rule.re.lastIndex = 0
      for (const m of text.matchAll(rule.re)) hits.push({ rule, index: m.index, end: m.index + m[0].length })
    }
    hits.sort((a, b) => a.index - b.index)
    const starts = [...new Set(hits.map(h => h.index))]
    for (const hit of hits) {
      const segEnd = starts.find(s => s > hit.index) ?? text.length
      if (hit.rule.exclude?.test(text.slice(Math.max(0, hit.index - (hit.rule.context ?? 0)), segEnd))) continue
      const inSeg = nums.filter(n => n.start >= hit.end && n.end <= segEnd)
      let pick: Num | undefined
      if (hit.rule.field === 'taxRate') {
        pick = inSeg.find(n => n.percent || (!n.money && n.value > 0 && n.value < 70)) ?? inSeg.find(n => n.value > 0 && n.value < 70)
        if (pick && !(pick.value > 0 && pick.value < 70)) pick = undefined
      } else {
        // An A-skat row often prints the withholding rate in its rate column ("A-skat 38% -11.459,49").
        const rate = hit.rule.field === 'aTax' ? inSeg.find(n => n.percent && n.value > 0 && n.value < 70) : undefined
        if (rate) candidates.push({ field: 'taxRate', value: rate.value, negative: false, rank: 1, line: text.slice(0, 140), fromTotals: totalsSection, order })
        const money = inSeg.filter(n => !n.percent && n.money)
        const pool = money.length ? money : inSeg.filter(n => !n.percent && n.value >= 10)
        if (!pool.length) continue
        if (amountX !== null && row.spans) {
          const placed = pool.map(n => ({ n, x: xOf(n.start, n.end)?.x1 ?? NaN })).filter(p => Number.isFinite(p.x))
          const usable = placed.filter(p => totalsX === null || Math.abs(p.x - amountX!) <= Math.abs(p.x - totalsX))
          pick = usable.sort((a, b) => Math.abs(a.x - amountX!) - Math.abs(b.x - amountX!))[0]?.n
        }
        if (!pick) pick = totalsColumn && pool.length >= 2 ? pool[pool.length - 2] : pool[pool.length - 1]
      }
      if (!pick) continue
      candidates.push({ field: hit.rule.field, value: pick.value, negative: pick.negative, rank: hit.rule.rank, line: text.slice(0, 140), fromTotals: totalsSection, order })
    }
  })
  const out: PayslipResult = {}
  for (const field of payslipFields) {
    const list = candidates.filter(c => c.field === field)
      .sort((a, b) => Number(a.fromTotals) - Number(b.fromTotals) || b.rank - a.rank || a.order - b.order)
    if (!list.length) continue
    const best = list[0]
    const alternatives = [...new Set(list.filter(c => !c.fromTotals && c.rank === best.rank && Math.abs(c.value - best.value) > 0.005).map(c => c.value))]
    out[field] = { value: best.value, negative: best.negative, line: best.line, alternatives, fromTotals: best.fromTotals }
  }
  return out
}

export function parsePayslip(text: string): PayslipResult {
  return parsePayslipRows(rowsFromText(text))
}

export interface PresetDraft { patch: Partial<IncomeInput>; warnings: Txt[]; ok: boolean }
const kr = (n: number) => new Intl.NumberFormat('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

/**
 * Turn confirmed payslip values into income parameters. When gross and net pay are both confirmed,
 * the net pay becomes the exact reference (to the øre) and other share/salary levels are estimated from it.
 */
export function toIncomePatch(v: Partial<Record<PayslipField, number>>): PresetDraft {
  const warnings: Txt[] = []
  const w = (zh: string, en: string) => warnings.push({ zh, en })
  const gross = v.gross
  if (!gross || !(gross > 0)) {
    w('未识别到税前月工资，请手动填写后再应用。', 'Gross monthly salary was not recognised; enter it before applying.')
    return { patch: {}, warnings, ok: false }
  }
  const patch: Partial<IncomeInput> = { mode: 'estimate', gross: round(gross, 2) }
  const share = v.share ?? 0
  const pension = v.pension ?? 0
  const atp = v.atp ?? 0
  const benefits = v.benefits ?? 0
  if (v.share === undefined) w('未识别购股扣款，按 0% 处理；如有购股请填写。', 'No share plan deduction recognised; treated as 0%. Fill it in if you have one.')
  if (v.pension === undefined) w('未识别员工养老金，按 0 处理。', 'No employee pension recognised; treated as 0.')
  if (v.atp === undefined) w('未识别 ATP，按 0 处理。', 'No ATP recognised; treated as 0.')
  const sp = share / gross * 100
  const pp = pension / gross * 100
  if (sp > 15) w(`购股扣款约为工资的 ${sp.toFixed(1)}%，超过 0–15%。请确认没有读成累计列；当前比例先设为 15%（估算）。`, `The share deduction is about ${sp.toFixed(1)}% of salary, above 0–15%. Make sure it is not a year-to-date figure; the current rate is set to 15% (estimate).`)
  if (pp > 30) {
    w('员工养老金超过工资的 30%，可能读错列；请核对。', 'Employee pension exceeds 30% of salary — probably the wrong column; please check.')
    return { patch: {}, warnings, ok: false }
  }
  patch.sharePct = round(Math.min(15, sp), 6)
  patch.pensionPct = round(pp, 6)
  patch.atp = round(atp, 2)
  patch.benefits = round(benefits, 2)
  patch.amRate = 8
  const amBase = gross - share - pension - atp + benefits
  if (v.am !== undefined && amBase > 0) {
    const expected = amBase * 0.08
    if (Math.abs(v.am - expected) > Math.max(5, expected * 0.03)) {
      w(`AM-bidrag ${kr(v.am)} 与 8% 计算值 ${kr(expected)} 不符：可能读成累计列，或有其他 AM 基数项。`, `AM-bidrag ${kr(v.am)} does not match 8% of the base (${kr(expected)}): it may be a year-to-date figure or there are other AM-liable items.`)
    }
  }
  const am = v.am ?? amBase * 0.08
  const afterAm = amBase - am
  if (v.taxRate !== undefined) {
    if (v.taxRate > 0 && v.taxRate < 70) patch.taxRate = round(v.taxRate, 2)
    else w('扣税比例超出 0–70%，未使用。', 'Withholding rate outside 0–70% was ignored.')
  }
  if (v.deduction !== undefined) {
    if (v.deduction <= Math.max(0, afterAm)) patch.deduction = round(v.deduction, 2)
    else w('月度扣除额大于应税收入，可能是年度或累计金额，未使用。', 'The monthly deduction exceeds taxable income — probably an annual or year-to-date amount; ignored.')
  }
  if (v.aTax !== undefined && afterAm > 0) {
    if (patch.taxRate === undefined && patch.deduction !== undefined && afterAm - patch.deduction > 0) {
      const rate = v.aTax / (afterAm - patch.deduction) * 100
      if (rate > 0 && rate < 70) { patch.taxRate = round(rate, 4); w('扣税比例由 A-skat 反推，请与税卡核对。', 'The withholding rate was derived from A-skat; check it against your tax card.') }
      else w('由 A-skat 反推的扣税比例不合理（可能读错列），未使用。', 'The rate derived from A-skat is implausible (possibly the wrong column) and was ignored.')
    } else if (patch.taxRate !== undefined && patch.deduction === undefined) {
      const ded = afterAm - v.aTax / (patch.taxRate / 100)
      if (ded >= 0 && ded <= afterAm) { patch.deduction = round(ded, 2); w('月度扣除额由 A-skat 与扣税比例反推，请与税卡核对。', 'The monthly deduction was derived from A-skat and the rate; check it against your tax card.') }
    }
  }
  if (patch.taxRate === undefined) w('未识别扣税比例，请按税卡（skattekort）填写。', 'Withholding rate not recognised; use the rate on your tax card (skattekort).')
  const net = v.net
  if (net === undefined) {
    w('未识别实发金额：只能按模型估算，结果不是工资单实发。', 'Net pay not recognised: the result is a model estimate, not your actual net pay.')
    return { patch: { ...patch, calibrate: false, refSharePct: patch.sharePct ?? 0 }, warnings, ok: true }
  }
  if (!(net > 0) || net > gross + benefits) {
    w(`实发 ${kr(net)} 不在 0 与税前工资之间，可能读错列；未作为基准。`, `Net pay ${kr(net)} is not between 0 and gross salary — probably the wrong column; not used as the reference.`)
    return { patch: { ...patch, calibrate: false, refSharePct: patch.sharePct ?? 0 }, warnings, ok: true }
  }
  if (v.am !== undefined && v.aTax !== undefined) {
    const other = gross - share - pension - atp - v.am - v.aTax - net
    if (other >= -0.005 && other <= gross * 0.15) patch.afterTaxDeductions = round(Math.max(0, other), 2)
    if (Math.abs(other) > gross * 0.03) {
      w(`扣项与实发之间相差 ${kr(other)}：可能有其他扣款/补贴，或读成了累计列。请核对。`, `Deductions and net pay differ by ${kr(other)}: there may be other deductions/allowances, or a year-to-date column was read. Please check.`)
    }
  }
  return {
    patch: { ...patch, calibrate: true, refGross: round(gross, 2), refSharePct: round(sp, 6), refNet: round(net, 2) },
    warnings, ok: true,
  }
}
