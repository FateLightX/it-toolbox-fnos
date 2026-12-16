import { Hono } from 'hono'
import { Resolver } from 'node:dns/promises'
import type { Env } from '../types'

export const dnsRoute = new Hono<{ Bindings: Env }>()

const TYPE_CODES: Record<string, number> = {
  A: 1,
  NS: 2,
  CNAME: 5,
  SOA: 6,
  MX: 15,
  TXT: 16,
  AAAA: 28,
}

const resolver = new Resolver()

dnsRoute.get('/', async (c) => {
  const domain = c.req.query('domain')?.trim()
  const rawType = (c.req.query('type') || 'A').toUpperCase()
  const type = rawType in TYPE_CODES ? rawType : 'A'
  if (!domain) return c.json({ success: false, error: 'domain is required' }, 400)

  const normalizedDomain = domain.toLowerCase().replace(/\.$/, '')
  const labels = normalizedDomain.split('.')
  if (
    !normalizedDomain ||
    normalizedDomain.length > 253 ||
    labels.some((label) => !label || label.length > 63 || !/^[a-z0-9_-]+$/i.test(label))
  ) {
    return c.json({ success: false, code: 'INVALID_DOMAIN', error: '请输入合法的域名' }, 400)
  }
  const internalDomain = normalizedDomain === 'localhost' ||
    normalizedDomain.endsWith('.localhost') ||
    normalizedDomain.endsWith('.local') ||
    normalizedDomain.endsWith('.internal') ||
    normalizedDomain.endsWith('.home.arpa') ||
    !normalizedDomain.includes('.')
  const allowLan = Boolean(c.env.config.allowLanTargets && c.env.session?.isAdmin)
  if (internalDomain && !allowLan) {
    return c.json({ success: false, code: 'FORBIDDEN', error: '内网域名查询需要管理员开启局域网模式' }, 403)
  }

  const cacheKey = `dns:${normalizedDomain}:${type}`
  try {
    const cached = await c.env.CACHE.get(cacheKey)
    if (cached) return c.json({ success: true, data: JSON.parse(cached), cached: true })
  } catch { /* cache miss */ }

  try {
    const records: Array<{ name: string; type: number; TTL: number; data: string }> = []
    const numericType = TYPE_CODES[type]

    if (type === 'A' || type === 'AAAA') {
      const values = type === 'A' ? await resolver.resolve4(normalizedDomain) : await resolver.resolve6(normalizedDomain)
      values.forEach((value) => records.push({ name: normalizedDomain, type: numericType, TTL: 0, data: value }))
    } else if (type === 'MX') {
      const values = await resolver.resolveMx(normalizedDomain)
      values.forEach((value) => records.push({ name: normalizedDomain, type: numericType, TTL: 0, data: `${value.priority} ${value.exchange}` }))
    } else if (type === 'TXT') {
      const values = await resolver.resolveTxt(normalizedDomain)
      values.forEach((value) => records.push({ name: normalizedDomain, type: numericType, TTL: 0, data: value.join(' ') }))
    } else if (type === 'CNAME') {
      const values = await resolver.resolveCname(normalizedDomain)
      values.forEach((value) => records.push({ name: normalizedDomain, type: numericType, TTL: 0, data: value }))
    } else if (type === 'NS') {
      const values = await resolver.resolveNs(normalizedDomain)
      values.forEach((value) => records.push({ name: normalizedDomain, type: numericType, TTL: 0, data: value }))
    } else {
      const value = await resolver.resolveSoa(normalizedDomain)
      records.push({
        name: normalizedDomain,
        type: numericType,
        TTL: value.minttl,
        data: `${value.nsname} ${value.hostmaster} ${value.serial} ${value.refresh} ${value.retry} ${value.expire} ${value.minttl}`,
      })
    }

    const data = { domain: normalizedDomain, type, records }
    await c.env.CACHE.put(cacheKey, JSON.stringify(data), { expirationTtl: 300 }).catch(() => undefined)
    return c.json({ success: true, data })
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? String((error as { code?: string }).code) : ''
    const message = code === 'ENOTFOUND' ? `域名不存在或当前 DNS 无法解析：${domain}` : `DNS 查询失败：${(error as Error).message}`
    return c.json({ success: false, code: code || 'DNS_ERROR', error: message }, 502)
  }
})
