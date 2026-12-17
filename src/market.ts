import { z } from 'zod'
import { products, type Scenario } from './model'

const timestamp = z.iso.datetime({ offset: true })
const source = z.url().max(500).refine(s => {
  const url = new URL(s)
  return url.protocol === 'https:' && !url.username && !url.password
})
const pct = z.number().finite().min(0).max(30)
export const quoteSchema = z.object({
  rate: pct, bondPrice: z.number().finite().min(1).max(120).optional(),
  kind: z.enum(['published', 'forecast', 'historical']),
  asOf: timestamp, source,
}).strict()
export const contributionSchema = z.object({
  bands: z.tuple([pct, pct, pct]), ioLow: pct, ioHigh: pct,
  asOf: z.iso.date(), source,
}).strict()
export const feedSchema = z.object({
  schemaVersion: z.literal(1), bidragVersion: z.string().min(1).max(100),
  permission: z.literal('authorized-for-public-redistribution'),
  quotes: z.object({ fixed: quoteSchema, kort: quoteSchema, f3: quoteSchema, f5: quoteSchema }).strict(),
  contributions: z.object({ fixed: contributionSchema, kort: contributionSchema, f3: contributionSchema, f5: contributionSchema }).strict(),
  quarterlyExtra: pct,
}).strict()
export type Feed = z.infer<typeof feedSchema>
export const marketSchema = z.object({
  schemaVersion: z.literal(1),
  status: z.enum(['manual-only', 'ok', 'failed', 'review-required']),
  message: z.string().max(500),
  lastAttempt: timestamp.nullable(), lastSuccess: timestamp.nullable(),
  data: feedSchema.nullable(),
}).strict()
export type Market = z.infer<typeof marketSchema>
export const emptyMarket: Market = {
  schemaVersion: 1, status: 'manual-only',
  message: '未配置经授权的公开数据源。请在官方页面核验后手动输入；匿名演示不是官方报价。',
  lastAttempt: null, lastSuccess: null, data: null,
}
export function quoteStale(kind: string, asOf: string, now = Date.now()): boolean {
  const stamp = Date.parse(asOf)
  return !Number.isFinite(stamp) || stamp > now + 5 * 60_000 || now - stamp > (kind === 'forecast' ? 45 : 3) * 86400_000
}
export function applyMarket(s: Scenario, market: Market, now = Date.now()): Scenario {
  if (market.status !== 'ok' || !market.data || !market.lastSuccess ||
    Date.parse(market.lastSuccess) > now + 5 * 60_000 ||
    now - Date.parse(market.lastSuccess) > 30 * 86400_000) throw new Error('来源不可用、未审阅或获取结果已过期；请手动核验')
  const next = structuredClone(s)
  next.demo = false
  next.quarterlyExtra = market.data.quarterlyExtra
  for (const p of products) {
    const q = market.data.quotes[p]
    const c = market.data.contributions[p]
    if (quoteStale(q.kind, q.asOf, now)) throw new Error('来源包含过期或无效报价时间，请手动核验；未覆盖您的参数')
    if (Date.parse(c.asOf) > now) throw new Error('价目表尚未生效，请手动核验')
    if (p === 'fixed' && q.bondPrice === undefined) throw new Error('固定利率缺少债券价格')
    next.loans[p] = {
      ...next.loans[p], rate: q.rate, bondPrice: q.bondPrice ?? 100, kind: q.kind, asOf: q.asOf, source: q.source,
      bidragMode: 'bands', bands: c.bands, ioLow: c.ioLow, ioHigh: c.ioHigh,
      bidragChecked: true, bidragAsOf: c.asOf, bidragSource: c.source,
    }
  }
  return next
}
