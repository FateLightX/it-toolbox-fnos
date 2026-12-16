import { promises as dns } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import type { IncomingHttpHeaders } from 'node:http'

const MAX_REDIRECTS = 2
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const BLOCKED_HOSTS = new Set([
  'metadata.google.internal',
  'metadata',
  'localhost.localdomain',
])

type AddressFamily = 4 | 6
type ResolvedAddress = { address: string; family: AddressFamily }
type TargetCheck = { ok: true; url: URL; addresses: ResolvedAddress[] } | { ok: false; error: string }
type SafeResponse = {
  response: Response
  body: string
  truncated: boolean
}

function normalizeHost(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '').toLowerCase()
}

function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b] = parts
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

function isPrivateIpv6(address: string): boolean {
  const h = normalizeHost(address)
  if (h === '::' || h === '::1') return true
  if (h.startsWith('fc') || h.startsWith('fd')) return true
  if (/^fe[89ab]/.test(h)) return true
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  return mapped ? isPrivateIpv4(mapped[1]) : false
}

function isMetadataAddress(address: string): boolean {
  const h = normalizeHost(address)
  return (
    h === '169.254.169.254' ||
    h === '169.254.170.2' ||
    h === '100.100.100.200' ||
    h === 'fd00:ec2::254'
  )
}

function isFakeIpv4(address: string): boolean {
  const parts = address.split('.').map(Number)
  return parts.length === 4 && parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)
}

function isFakeIpv6(address: string): boolean {
  const h = normalizeHost(address)
  return /^fc0[0-3]:/.test(h)
}

function isBlockedAddress(address: string, allowLan: boolean): boolean {
  if (isMetadataAddress(address)) return true
  const family = isIP(address)
  if (family === 4) {
    const privateAddress = isPrivateIpv4(address)
    return allowLan ? address.split('.').slice(0, 2).join('.') === '169.254' : privateAddress
  }
  if (family === 6) {
    const h = normalizeHost(address)
    const linkLocal = /^fe[89ab]/.test(h)
    return linkLocal || (!allowLan && isPrivateIpv6(address))
  }
  return true
}

function blockedHostname(hostname: string, allowLan: boolean): boolean {
  const h = normalizeHost(hostname)
  if (BLOCKED_HOSTS.has(h)) return true
  if (!allowLan && (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.home.arpa'))) return true
  return false
}

export async function validateTarget(input: string, allowLan = false): Promise<TargetCheck> {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return { ok: false, error: '无效 URL' }
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    return { ok: false, error: '只允许 HTTP/HTTPS 地址' }
  }

  const hostname = normalizeHost(url.hostname)
  if (!hostname) return { ok: false, error: 'URL 缺少主机名' }
  if (blockedHostname(hostname, allowLan)) return { ok: false, error: '默认禁止访问本地或元数据地址' }

  let addresses: ResolvedAddress[]
  if (isIP(hostname)) {
    addresses = [{ address: hostname, family: isIP(hostname) as AddressFamily }]
  } else {
    try {
      const resolved = await dns.lookup(hostname, { all: true, verbatim: true })
      addresses = resolved.map((item) => ({
        address: item.address,
        family: item.family as AddressFamily,
      }))
    } catch {
      return { ok: false, error: `无法解析主机名：${hostname}` }
    }
  }

  if (!addresses.length) return { ok: false, error: `无法解析主机名：${hostname}` }

  const hostIsIp = isIP(hostname) !== 0
  const allFakeIp = addresses.every((item) => isFakeIpv4(item.address) || isFakeIpv6(item.address))
  if (!allowLan && !hostIsIp && allFakeIp) {
    const ipv4 = addresses.filter((item) => isFakeIpv4(item.address))
    if (ipv4.length) addresses = ipv4
  } else if (addresses.some((item) => isBlockedAddress(item.address, allowLan))) {
    return { ok: false, error: allowLan ? '目标包含元数据或链路本地地址' : '默认禁止访问内网、回环或元数据地址' }
  }

  return { ok: true, url, addresses }
}

export function validatePublicUrl(input: string): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return { ok: false, error: '无效 URL' }
  }
  if (!['http:', 'https:'].includes(url.protocol)) return { ok: false, error: '只允许 HTTP/HTTPS 地址' }
  const hostname = normalizeHost(url.hostname)
  if (blockedHostname(hostname, false)) return { ok: false, error: '默认禁止访问本地或元数据地址' }
  if (isIP(hostname) && isBlockedAddress(hostname, false)) return { ok: false, error: '默认禁止访问内网、回环或元数据地址' }
  return { ok: true, url }
}

function headersToObject(headers: HeadersInit | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  if (!headers) return result
  const normalized = new Headers(headers)
  normalized.forEach((value, key) => {
    result[key] = value
  })
  return result
}

function requestOnce(
  target: TargetCheck & { ok: true },
  init: RequestInit,
): Promise<{ status: number; statusText: string; headers: IncomingHttpHeaders; body: string }> {
  const address = target.addresses[0]
  const requestHeaders = headersToObject(init.headers)
  const method = (init.method || 'GET').toUpperCase()
  const body = typeof init.body === 'string' ? init.body : undefined
  if (body && !requestHeaders['content-length']) requestHeaders['content-length'] = String(Buffer.byteLength(body))
  const requestModule = target.url.protocol === 'https:' ? https : http
  const options = {
    hostname: normalizeHost(target.url.hostname),
    port: target.url.port || (target.url.protocol === 'https:' ? 443 : 80),
    path: `${target.url.pathname}${target.url.search}`,
    method,
    headers: requestHeaders,
    servername: normalizeHost(target.url.hostname),
    lookup: (
      _hostname: string,
      lookupOptions: { all?: boolean },
      callback: (err: Error | null, address: string | ResolvedAddress[], family?: AddressFamily) => void,
    ) => {
      if (lookupOptions?.all) callback(null, [address])
      else callback(null, address.address, address.family)
    },
  } as https.RequestOptions

  return new Promise((resolve, reject) => {
    const req = requestModule.request(options, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy(new Error('RESPONSE_TOO_LARGE'))
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        resolve({
          status: res.statusCode || 0,
          statusText: res.statusMessage || '',
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        })
      })
    })

    req.setTimeout(12000, () => req.destroy(new Error('TIMEOUT')))
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

export async function safeFetch(
  input: string,
  init: RequestInit = {},
  options: { allowLan?: boolean } = {},
): Promise<{ ok: true; result: SafeResponse } | { ok: false; error: string }> {
  let current = input

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = await validateTarget(current, options.allowLan === true)
    if (!target.ok) return target

    let response: Awaited<ReturnType<typeof requestOnce>>
    try {
      response = await requestOnce(target, init)
    } catch (error) {
      const message = error instanceof Error ? error.message : '请求失败'
      if (message === 'TIMEOUT') return { ok: false, error: '请求超时' }
      if (message === 'RESPONSE_TOO_LARGE') return { ok: false, error: '响应超过 2 MB 限制' }
      return { ok: false, error: `请求失败：${message}` }
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.location
      if (!location) return { ok: true, result: { response: new Response('', { status: response.status, statusText: response.statusText, headers: response.headers as HeadersInit }), body: '', truncated: false } }
      current = new URL(location, target.url).toString()
      continue
    }

    return {
      ok: true,
      result: {
        response: new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers as HeadersInit,
        }),
        body: response.body,
        truncated: false,
      },
    }
  }

  return { ok: false, error: '重定向次数超过限制（最多 2 次）' }
}

export type { ResolvedAddress }
