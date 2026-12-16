import { Hono } from 'hono'
import { isIP } from 'node:net'
import type { IpInfo } from '@toolbox/types/api'
import type { Env } from '../types'

export const ipRoute = new Hono<{ Bindings: Env }>()

function isPrivateIp(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number)
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  const h = address.toLowerCase()
  return h === '::1' || h.startsWith('fc') || h.startsWith('fd') || /^fe[89ab]/.test(h)
}

async function getOwnIp(): Promise<string> {
  const res = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`获取 NAS 出口 IP 失败（HTTP ${res.status}）`)
  const data = await res.json() as { ip?: string }
  if (!data.ip) throw new Error('IP 服务未返回地址')
  return data.ip
}

async function lookupIp(ip: string): Promise<IpInfo> {
  if (isPrivateIp(ip)) {
    return {
      ip,
      city: '内网地址',
      country: '局域网',
      region: '内网地址',
      timezone: 'Unknown',
      asn: 'Unknown',
      asOrganization: 'Private Network',
      latitude: 0,
      longitude: 0,
    }
  }

  const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`IP 查询失败（HTTP ${res.status}）`)
  const data = await res.json() as Record<string, unknown>
  if (data.success === false) throw new Error(String(data.message || 'IP 查询失败'))
  const connection = data.connection && typeof data.connection === 'object' ? data.connection as Record<string, unknown> : {}
  const timezone = data.timezone && typeof data.timezone === 'object' ? data.timezone as Record<string, unknown> : {}
  return {
    ip: String(data.ip || ip),
    city: String(data.city || 'Unknown'),
    country: String(data.country || 'Unknown'),
    region: String(data.region || 'Unknown'),
    timezone: String(timezone.id || 'Unknown'),
    asn: connection.asn ? `AS${connection.asn}` : 'Unknown',
    asOrganization: String(connection.org || connection.isp || 'Unknown'),
    latitude: Number(data.latitude || 0),
    longitude: Number(data.longitude || 0),
  }
}

ipRoute.get('/', async (c) => {
  const queryIp = c.req.query('ip')?.trim()
  if (queryIp && isIP(queryIp) === 0) {
    return c.json({ success: false, code: 'INVALID_IP', error: '请输入合法的 IPv4 或 IPv6 地址' }, 400)
  }
  let ip = queryIp || ''

  try {
    if (!ip) ip = await getOwnIp()
    const cacheKey = `ip:${ip.toLowerCase()}`
    const cached = await c.env.CACHE.get(cacheKey)
    if (cached) return c.json({ success: true, data: JSON.parse(cached), cached: true })

    const data = await lookupIp(ip)
    await c.env.CACHE.put(cacheKey, JSON.stringify(data), { expirationTtl: 3600 }).catch(() => undefined)
    return c.json({ success: true, data, cached: false })
  } catch (error) {
    return c.json({ success: false, code: 'IP_LOOKUP_FAILED', error: (error as Error).message }, 502)
  }
})
