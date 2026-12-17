import { describe, expect, it } from 'vitest'
import { applyMarket, emptyMarket, quoteStale, type Feed, type Market } from '../src/market'
import { createScenario } from '../src/model'
import { verifyFeed } from './refresh-data'

function feed(): Feed {
  const quote = { rate: 4, bondPrice: 98, asOf: '2026-12-17T09:00:00Z', source: 'https://example.com/authorized', kind: 'published' as const }
  const contribution = { bands: [0.4, 0.8, 1.2] as [number, number, number], ioLow: 0, ioHigh: 0.8, source: 'https://example.com/reviewed.pdf', asOf: '2026-01-01' }
  return {
    schemaVersion: 1, permission: 'authorized-for-public-redistribution', bidragVersion: 'reviewed-test-1', quarterlyExtra: 0.05,
    quotes: { fixed: quote, kort: quote, f3: { ...quote, kind: 'forecast' }, f5: { ...quote, kind: 'forecast' } },
    contributions: { fixed: contribution, kort: contribution, f3: contribution, f5: contribution },
  }
}
const now = Date.parse('2026-12-17T12:00:00Z')
describe('authorized data refresh guardrails', () => {
  it('requires explicit public redistribution authorization and reviewed contribution version', () => {
    expect(verifyFeed(feed(), 'reviewed-test-1', now)).toEqual(feed())
    expect(() => verifyFeed(feed(), 'new-unreviewed-version', now)).toThrow('REVIEW_REQUIRED')
    expect(() => verifyFeed({ ...feed(), permission: 'unknown' }, 'reviewed-test-1', now)).toThrow()
    const changed = structuredClone(feed()); changed.contributions.fixed.bands[0] += 0.1
    expect(() => verifyFeed(changed, 'reviewed-test-1', now, feed())).toThrow('REVIEW_REQUIRED')
  })
  it('rejects stale/future quotes, missing bond prices and extra financial payloads', () => {
    const f = feed(); f.quotes.fixed = { ...f.quotes.fixed, asOf: '2026-01-01T00:00:00Z' }
    expect(() => verifyFeed(f, 'reviewed-test-1', now)).toThrow('STALE_QUOTE')
    f.quotes.fixed.asOf = '2027-01-01T00:00:00Z'
    expect(() => verifyFeed(f, 'reviewed-test-1', now)).toThrow('STALE_QUOTE')
    f.quotes.fixed.asOf = '2026-12-17T09:00:00Z'; delete f.quotes.fixed.bondPrice
    expect(() => verifyFeed(f, 'reviewed-test-1', now)).toThrow('MISSING_BOND_PRICE')
    expect(() => verifyFeed({ ...feed(), householdIncome: 12345 }, 'reviewed-test-1', now)).toThrow()
  })
  it('never applies failed, unreviewed, missing or expired data to manual inputs', () => {
    const s = createScenario(false)
    expect(() => applyMarket(s, emptyMarket, now)).toThrow()
    const m: Market = { ...emptyMarket, status: 'ok', data: feed(), lastSuccess: '2026-12-17T10:00:00Z' }
    const next = applyMarket(s, m, now)
    expect(next.demo).toBe(false)
    expect(next.loans.f3.kind).toBe('forecast')
    expect(next.loans.fixed.bidragChecked).toBe(true)
    expect(s.loans.fixed.bidragMode).toBe('missing')
    expect(() => applyMarket(s, { ...m, status: 'failed' }, now)).toThrow()
    expect(() => applyMarket(s, { ...m, lastSuccess: '2026-01-01T00:00:00Z' }, now)).toThrow()
    expect(quoteStale('published', 'invalid', now)).toBe(true)
    expect(quoteStale('forecast', '2026-11-23T09:00:00Z', now)).toBe(false)
  })
})
