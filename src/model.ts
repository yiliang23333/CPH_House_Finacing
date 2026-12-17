import { z } from 'zod'
import { registerMsg } from './i18n'
import { anonymousIncome, incomeProblems, incomeSchema } from './income'

export const products = ['fixed', 'kort', 'f3', 'f5'] as const
export type Product = typeof products[number]
export const productNames: Record<Product, string> = {
  fixed: 'Obligationslån', kort: 'FlexKort', f3: 'FlexLån F3', f5: 'FlexLån F5',
}
const money = z.number().finite().min(0).max(1e9)
const percent = z.number().finite().min(0).max(30)
const date = z.union([z.literal(''), z.iso.date(), z.iso.datetime({ offset: true })])
const link = z.string().max(500).refine(s => {
  if (!s) return true
  try { const url = new URL(s); return url.protocol === 'https:' && !url.username && !url.password }
  catch { return false }
}, '来源必须是有效且不含凭据的 HTTPS 链接')
const rateSchema = z.object({
  rate: percent,
  bondPrice: z.number().finite().min(1).max(120),
  resetAfterMonths: z.number().int().min(1).max(600),
  resetRate: percent.nullable(),
  kind: z.enum(['manual', 'demo', 'published', 'forecast', 'historical']),
  asOf: date,
  source: link,
  bidragMode: z.enum(['missing', 'flat', 'bands']),
  bidragFlat: percent.nullable(),
  bands: z.tuple([percent.nullable(), percent.nullable(), percent.nullable()]),
  ioLow: percent.nullable(),
  ioHigh: percent.nullable(),
  bidragChecked: z.boolean(),
  bidragAsOf: z.union([z.literal(''), z.iso.date()]),
  bidragSource: link,
}).strict()
export type LoanInput = z.infer<typeof rateSchema>

export const budgetKeys = {
  housing: ['propertyTax', 'homeInsurance', 'utilities', 'heating', 'maintenance', 'association'],
  living: ['groceries', 'dining', 'entertainment', 'travel', 'personal', 'otherLiving'],
  fixed: ['carPayment', 'carRunning', 'transport', 'childcare', 'insurance', 'subscriptions', 'existingDebtPayment', 'otherFixed'],
} as const
export const expenseNames: Record<string, string> = {
  propertyTax: '住宅税 / Ejendomsskatter', homeInsurance: '住宅保险', utilities: '水电', heating: '供暖',
  maintenance: '维修储备', association: '物业 / Ejerforening',
  groceries: '买菜与日用品', dining: '外食 / 咖啡', entertainment: '娱乐', travel: '旅行储备',
  personal: '衣物与个人消费', otherLiving: '其他消费',
  carPayment: '汽车贷款 / 租赁月供', carRunning: '汽车保险、燃油与养护', transport: '公共交通',
  childcare: '托育 / 抚养', insurance: '其他保险', subscriptions: '通信与订阅',
  existingDebtPayment: '已有债务月供', otherFixed: '其他固定开支',
}
export const expenseNamesEn: Record<string, string> = {
  propertyTax: 'Property taxes / Ejendomsskatter', homeInsurance: 'Home insurance', utilities: 'Water & electricity', heating: 'Heating',
  maintenance: 'Maintenance reserve', association: 'Owners\' association / Ejerforening',
  groceries: 'Groceries & household', dining: 'Eating out / café', entertainment: 'Entertainment', travel: 'Travel reserve',
  personal: 'Clothing & personal', otherLiving: 'Other spending',
  carPayment: 'Car loan / lease payment', carRunning: 'Car insurance, fuel & upkeep', transport: 'Public transport',
  childcare: 'Childcare / dependants', insurance: 'Other insurance', subscriptions: 'Phone & subscriptions',
  existingDebtPayment: 'Existing debt payments', otherFixed: 'Other fixed costs',
}
const expensesSchema = z.object({
  propertyTax: money, homeInsurance: money, utilities: money, heating: money, maintenance: money, association: money,
  groceries: money, dining: money, entertainment: money, travel: money, personal: money, otherLiving: money,
  carPayment: money, carRunning: money, transport: money, childcare: money, insurance: money, subscriptions: money,
  existingDebtPayment: money, otherFixed: money,
}).strict()
export const scenarioShape = z.object({
  version: z.literal(2),
  demo: z.boolean(),
  name: z.string().trim().min(1).max(80),
  income: incomeSchema,
  additionalNet: money, otherGross: money,
  existingDebt: money, unusedCredit: money, reserve: money,
  price: money.positive(), valuation: money.positive(), downPayment: money, liquidSavings: money,
  amounts: z.tuple([money.positive(), money.positive(), money.positive(), money.positive()]),
  selected: z.array(z.enum(products)).min(1, '至少选择一种利息模式').max(4),
  years: z.number().int().min(1).max(30),
  ioYears: z.number().int().min(0).max(10),
  taxRelief: z.number().finite().min(0).max(60),
  taxAlreadyIncluded: z.boolean(),
  paymentsPerYear: z.union([z.literal(12), z.literal(4)]),
  quarterlyExtra: percent.nullable(),
  financeFees: z.boolean(),
  setupFee: money, registrationFee: money, settlementPct: percent, transactionFee: money,
  bankMode: z.enum(['auto', 'none']),
  bankRate: percent, bankYears: z.number().int().min(1).max(30), bankFee: money,
  housingMode: z.enum(['total', 'detail']), housingTotal: money,
  livingMode: z.enum(['total', 'detail']), livingTotal: money,
  expenses: expensesSchema,
  loans: z.object({ fixed: rateSchema, kort: rateSchema, f3: rateSchema, f5: rateSchema }).strict(),
}).strict().refine(s => s.ioYears < s.years, { message: '先息后本年限必须小于总年限', path: ['ioYears'] })
export type Scenario = z.infer<typeof scenarioShape>
/** Full validation used before calculating, auto-saving or exporting. Loading only needs `scenarioShape`. */
export const scenarioSchema = scenarioShape.superRefine((s, ctx) => {
  for (const p of incomeProblems(s.income)) ctx.addIssue({ code: 'custom', path: ['income', p.field ?? 'gross'], message: registerMsg(p.text) })
})

export const savedSchema = z.array(scenarioShape).max(30)
export const exportSchema = z.object({
  format: z.literal('cph-house-financing'), version: z.literal(2), scenario: scenarioShape,
}).strict()
// Version 1 stored ready-made net salary scenarios; carry the chosen net amount into direct mode.
export function migrateScenario(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || (raw as { version?: unknown }).version !== 1) return raw
  const { salaryPreset, netSeven, netFive, customNet, grossMonthly, ...rest } = raw as Record<string, unknown>
  const net = salaryPreset === 'five' ? netFive : salaryPreset === 'seven' ? netSeven : customNet
  return {
    ...rest, version: 2, otherGross: 0, selected: [...products],
    income: { ...anonymousIncome(), mode: 'direct', gross: typeof grossMonthly === 'number' ? grossMonthly : 0, directNet: typeof net === 'number' ? net : 0 },
  }
}

export const sourceUrls = {
  rates: 'https://rd.dk/kurser-og-renter',
  forecast: 'https://rd.dk/kurser-og-renter/renteprognose',
  bidrag: 'https://rd.dk/PDF/Privat/Prisblad-privat.pdf',
  calculator: 'https://rd.dk/laaneberegnere',
  tax: 'https://rd.dk/kundeservice/faq-and-guides/faq/brutto-netto-ved-huskoeb',
  skat: 'https://skat.dk/borger/fradrag/fradrag-for-renter',
  bank: 'https://danskebank.dk/privat/mit-liv/bolig/koebe-bolig/hvor-meget-kan-jeg-koebe-bolig-for',
  terms: 'https://rd.dk/kundeservice/vilkaar-for-brug',
}

export function createScenario(demo = true): Scenario {
  const loan = (rate: number, months: number): LoanInput => ({
    rate, bondPrice: 98, resetAfterMonths: months, resetRate: null,
    kind: demo ? 'demo' : 'manual', asOf: '', source: '',
    bidragMode: demo ? 'bands' : 'missing', bidragFlat: null,
    bands: demo ? [0.4, 0.8, 1.2] : [null, null, null],
    ioLow: demo ? 0 : null, ioHigh: demo ? 0.8 : null,
    bidragChecked: false, bidragAsOf: '', bidragSource: '',
  })
  return {
    version: 2, demo, name: demo ? '匿名演示方案' : '我的购房方案',
    income: anonymousIncome(), additionalNet: 5000, otherGross: 15000,
    existingDebt: 0, unusedCredit: 0, reserve: 5000,
    price: 3200000, valuation: 3200000, downPayment: 800000, liquidSavings: 1000000,
    amounts: [2000000, 2100000, 2200000, 2300000],
    selected: [...products],
    years: 30, ioYears: 0, taxRelief: 25.6, taxAlreadyIncluded: false,
    paymentsPerYear: 12, quarterlyExtra: null,
    financeFees: false, setupFee: 0, registrationFee: 0, settlementPct: 0, transactionFee: 0,
    bankMode: 'auto', bankRate: 6, bankYears: 20, bankFee: 0,
    housingMode: 'total', housingTotal: 3000, livingMode: 'detail', livingTotal: 5000,
    expenses: {
      propertyTax: 800, homeInsurance: 300, utilities: 400, heating: 500, maintenance: 700, association: 300,
      groceries: 2400, dining: 900, entertainment: 500, travel: 500, personal: 500, otherLiving: 200,
      carPayment: 0, carRunning: 1200, transport: 400, childcare: 0, insurance: 250,
      subscriptions: 250, existingDebtPayment: 0, otherFixed: 0,
    },
    loans: { fixed: loan(4, 360), kort: loan(3, 6), f3: loan(3.5, 36), f5: loan(3.75, 60) },
  }
}
