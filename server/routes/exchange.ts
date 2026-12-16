import { Hono } from 'hono'
import type { Env } from '../types'
import type { ExchangeRateInfo } from '@toolbox/types/api'

export const exchangeRoute = new Hono<{ Bindings: Env }>()

const EXCHANGE_API_URL = 'https://api.exchangerate-api.com/v4/latest'
const CURRENCY_RE = /^[A-Z]{3}$/

function parseCurrency(value: string | undefined, fallback: string): string | null {
  const normalized = (value ?? fallback).trim().toUpperCase()
  return CURRENCY_RE.test(normalized) ? normalized : null
}

function parseAmount(value: string | undefined): number | null {
  if (value === undefined || value.trim() === '') return 1
  const amount = Number(value)
  return Number.isFinite(amount) && amount >= 0 ? amount : null
}

exchangeRoute.get('/', async (c) => {
  const from = parseCurrency(c.req.query('from'), 'USD')
  const to = parseCurrency(c.req.query('to'), 'CNY')
  const amount = parseAmount(c.req.query('amount'))

  if (!from || !to) {
    return c.json({ success: false, error: 'Invalid currency code' }, 400)
  }
  if (amount === null) {
    return c.json({ success: false, error: 'Invalid amount' }, 400)
  }

  const cacheKey = `cache:exchange:${from}:${to}`

  try {
    const cached = await c.env.CACHE.get(cacheKey)
    if (cached) {
      const data = JSON.parse(cached)
      const rate = Number(data.rate)
      const result = amount * rate
      if (Number.isFinite(rate) && rate > 0 && Number.isFinite(result)) {
        return c.json({
          success: true,
          data: {
            rate,
            from,
            to,
            amount,
            result,
            timestamp: data.timestamp,
            cached: true,
          },
        })
      }
    }
  } catch { /* 缓存不可用不影响查询 */ }

  try {
    const res = await fetch(`${EXCHANGE_API_URL}/${from}`, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) {
      return c.json({ success: false, error: 'Exchange API request failed' }, 502)
    }

    const json = await res.json() as { rates: Record<string, number>; base: string; time_last_updated: number }
    if (!json || typeof json.rates !== 'object') {
      return c.json({ success: false, error: 'Invalid exchange API response' }, 502)
    }
    const rate = Number(json.rates?.[to])

    if (!Number.isFinite(rate) || rate <= 0) {
      return c.json({ success: false, error: `Currency ${to} not found` }, 400)
    }
    const result = amount * rate
    if (!Number.isFinite(result)) {
      return c.json({ success: false, error: 'Result is out of range' }, 400)
    }

    const timestamp = json.time_last_updated || Math.floor(Date.now() / 1000)
    const cacheData = { rate, timestamp }

    try {
      await c.env.CACHE.put(cacheKey, JSON.stringify(cacheData), { expirationTtl: 3600 })
    } catch { /* 缓存不可用不影响查询 */ }

    return c.json({
      success: true,
      data: {
        rate,
        from,
        to,
        amount,
        result,
        timestamp,
        cached: false,
      },
    })
  } catch (e) {
    return c.json({ success: false, error: (e as Error).message }, 500)
  }
})

exchangeRoute.get('/rates', async (c) => {
  const base = parseCurrency(c.req.query('base'), 'USD')
  if (!base) return c.json({ success: false, error: 'Invalid currency code' }, 400)
  const cacheKey = `cache:exchange:rates:${base}`

  try {
    const cached = await c.env.CACHE.get(cacheKey)
    if (cached) {
      const data = JSON.parse(cached) as ExchangeRateInfo
      if (data?.rates && typeof data.rates === 'object' && Object.values(data.rates).some((value) => Number.isFinite(Number(value)))) {
        return c.json({ success: true, data, cached: true })
      }
    }
  } catch { /* 缓存不可用不影响查询 */ }

  try {
    const res = await fetch(`${EXCHANGE_API_URL}/${base}`, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) {
      return c.json({ success: false, error: 'Exchange API request failed' }, 502)
    }

    const json = await res.json() as { rates: Record<string, number>; base: string; time_last_updated: number }
    if (!json || typeof json.rates !== 'object') {
      return c.json({ success: false, error: 'Invalid exchange API response' }, 502)
    }
    const data: ExchangeRateInfo = {
      base: json.base,
      rates: json.rates,
      timestamp: json.time_last_updated || Math.floor(Date.now() / 1000),
    }

    try {
      await c.env.CACHE.put(cacheKey, JSON.stringify(data), { expirationTtl: 3600 })
    } catch { /* 缓存不可用不影响查询 */ }

    return c.json({ success: true, data, cached: false })
  } catch (e) {
    return c.json({ success: false, error: (e as Error).message }, 500)
  }
})
