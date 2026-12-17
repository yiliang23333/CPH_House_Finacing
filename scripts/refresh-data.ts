import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { feedSchema, marketSchema, quoteStale, type Market } from '../src/market.ts'

export function verifyFeed(raw: unknown, approvedVersion: string, now = Date.now(), previous?: Market['data']) {
  const data = feedSchema.parse(raw)
  if (!approvedVersion || data.bidragVersion !== approvedVersion) throw new Error('REVIEW_REQUIRED')
  if (previous?.bidragVersion === data.bidragVersion &&
    JSON.stringify([previous.contributions, previous.quarterlyExtra]) !== JSON.stringify([data.contributions, data.quarterlyExtra])) {
    throw new Error('REVIEW_REQUIRED')
  }
  for (const [product, quote] of Object.entries(data.quotes)) {
    if (quoteStale(quote.kind, quote.asOf, now)) throw new Error('STALE_QUOTE')
    if (product === 'fixed' && quote.bondPrice === undefined) throw new Error('MISSING_BOND_PRICE')
  }
  for (const contribution of Object.values(data.contributions)) {
    if (Date.parse(contribution.asOf) > now) throw new Error('FUTURE_PRICE_LIST')
  }
  return data
}

async function main() {
  const path = new URL('../public/market-data.json', import.meta.url)
  const previous = marketSchema.parse(JSON.parse(await readFile(path, 'utf8')))
  const now = new Date().toISOString()
  const endpoint = process.env.AUTHORIZED_RATE_FEED_URL
  let next: Market
  let failed = false
  if (!endpoint) {
    next = { ...previous, status: 'manual-only', lastAttempt: now, message: '未配置经授权且可公开再分发的数据源。请在官方页面核验并手动输入；未执行银行页面抓取。' }
  } else {
    try {
      const url = new URL(endpoint)
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('INVALID_FEED_URL')
      const token = process.env.AUTHORIZED_RATE_FEED_TOKEN
      const response = await fetch(url, {
        signal: AbortSignal.timeout(20000), redirect: 'error',
        headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      })
      if (!response.ok) throw new Error('FEED_UNAVAILABLE')
      const text = await response.text()
      if (Buffer.byteLength(text) > 100_000) throw new Error('FEED_TOO_LARGE')
      const data = verifyFeed(JSON.parse(text), process.env.APPROVED_BIDRAG_VERSION ?? '', Date.now(), previous.data)
      next = { schemaVersion: 1, status: 'ok', message: '经授权来源已获取。报价时点与获取时点不同，请核对产品条件；预测不代表当前报价。', lastAttempt: now, lastSuccess: now, data }
    } catch (error) {
      const review = error instanceof Error && error.message === 'REVIEW_REQUIRED'
      next = {
        ...previous, status: review ? 'review-required' : 'failed', lastAttempt: now,
        message: review ? '价目表版本未经人工批准，未替换已有数据。请审阅原始文件后更新批准版本。' : '数据获取或严格校验失败。保留最后成功快照，仅作历史参考；请手动核验。',
      }
      failed = true
    }
  }
  await writeFile(path, JSON.stringify(marketSchema.parse(next), null, 2) + '\n')
  // Never log source payloads, authenticated endpoints, tokens or user financial data.
  console.log(`Public data status: ${next.status}`)
  if (failed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main().catch(() => {
  console.error('Public data refresh failed before a validated status could be written.')
  process.exitCode = 1
})
