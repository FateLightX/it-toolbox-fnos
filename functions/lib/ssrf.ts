/**
 * 外发请求安全校验：仅允许公网 http/https，拦截内网/回环/云元数据地址，限制重定向与响应体积。
 */

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
])

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa']

const MAX_REDIRECTS = 2
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false
  const [a, b] = parts

  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 192 && b === 0) return true
  if (a === 198 && b === 51 && parts[2] === 100) return true
  if (a === 203 && b === 0 && parts[2] === 113) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true
  return false
}

function normalizeHost(host: string): string {
  return host.replace(/^\[|\]$/g, '').toLowerCase()
}

function ipv4FromGroups(high: number, low: number): string {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.')
}

function parseIpv6Groups(address: string): number[] | null {
  const normalized = normalizeHost(address)
  const halves = normalized.split('::')
  if (halves.length > 2) return null

  const parsePart = (part: string): number[] | null => {
    if (!part) return []
    const groups: number[] = []
    const items = part.split(':')
    for (let index = 0; index < items.length; index++) {
      const item = items[index]
      if (item.includes('.')) {
        if (index !== items.length - 1) return null
        const octets = item.split('.').map(Number)
        if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3])
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(item)) return null
        groups.push(Number.parseInt(item, 16))
      }
    }
    return groups
  }

  const left = parsePart(halves[0])
  const right = parsePart(halves[1] ?? '')
  if (!left || !right) return null
  if (halves.length === 1) return left.length === 8 ? left : null
  const missing = 8 - left.length - right.length
  if (missing < 1) return null
  return [...left, ...Array<number>(missing).fill(0), ...right]
}

function embeddedIpv4(address: string): string | null {
  const groups = parseIpv6Groups(address)
  if (!groups) return null
  if (groups.slice(0, 5).every((n) => n === 0) && groups[5] === 0xffff) {
    return ipv4FromGroups(groups[6], groups[7])
  }
  if (groups.slice(0, 6).every((n) => n === 0) && !(groups[6] === 0 && groups[7] <= 1)) {
    return ipv4FromGroups(groups[6], groups[7])
  }
  if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every((n) => n === 0)) {
    return ipv4FromGroups(groups[6], groups[7])
  }
  if (groups[0] === 0x2002) return ipv4FromGroups(groups[1], groups[2])
  return null
}

function isPrivateIpv6(host: string): boolean {
  if (!normalizeHost(host).includes(':')) return false
  const groups = parseIpv6Groups(host)
  if (!groups) return true
  if (groups.every((n) => n === 0)) return true
  if (groups.slice(0, 7).every((n) => n === 0) && groups[7] <= 1) return true
  if ((groups[0] & 0xfe00) === 0xfc00) return true
  if ((groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xffc0) === 0xfec0) return true
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true
  const mapped = embeddedIpv4(host)
  return mapped ? isPrivateIpv4(mapped) : false
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: string }

export function validatePublicUrl(input: string): UrlCheck {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return { ok: false, error: 'Invalid URL' }
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    return { ok: false, error: 'Only HTTP/HTTPS URLs are allowed' }
  }

  const host = normalizeHost(url.hostname)
  if (!host) return { ok: false, error: 'URL host is required' }
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return { ok: false, error: 'Private or local addresses are not allowed' }
  }
  if (isPrivateIpv4(host) || isPrivateIpv6(host)) {
    return { ok: false, error: 'Private or local addresses are not allowed' }
  }

  return { ok: true, url }
}

export interface SafeFetchResult {
  response: Response
  body: string
  truncated: boolean
}

/**
 * 手动跟随最多 2 次重定向，每一跳都重新做公网校验，并限制响应体大小。
 */
export async function safeFetch(
  input: string,
  init: RequestInit = {},
): Promise<{ ok: true; result: SafeFetchResult } | { ok: false; error: string }> {
  let current = input
  // 整个转发（含重定向）共用一个总预算，避免多次跳转累加超时拖到边缘 502
  const totalTimeout = AbortSignal.timeout(12000)

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = validatePublicUrl(current)
    if (!check.ok) return { ok: false, error: check.error }

    const response = await fetch(check.url.toString(), {
      ...init,
      redirect: 'manual',
      signal: init.signal ?? totalTimeout,
    })

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) return { ok: true, result: { response, body: '', truncated: false } }
      current = new URL(location, check.url).toString()
      continue
    }

    const contentLength = Number(response.headers.get('content-length') ?? 0)
    if (contentLength > MAX_RESPONSE_BYTES) {
      return { ok: false, error: 'Response too large (max 2MB)' }
    }

    const body = await response.text()
    if (body.length > MAX_RESPONSE_BYTES) {
      return { ok: true, result: { response, body: body.slice(0, MAX_RESPONSE_BYTES), truncated: true } }
    }

    return { ok: true, result: { response, body, truncated: false } }
  }

  return { ok: false, error: 'Too many redirects (max 2)' }
}
