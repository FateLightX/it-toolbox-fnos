import { promises as dns } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import { brotliDecompress, gunzip, inflate, zstdDecompress } from 'node:zlib'
import type { IncomingHttpHeaders } from 'node:http'

const MAX_REDIRECTS = 2
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const TOTAL_TIMEOUT_MS = 12_000
const BLOCKED_HOSTS = new Set([
  'metadata.google.internal',
  'metadata',
  'localhost.localdomain',
])
const METADATA_IPV4 = new Set([
  '169.254.169.254',
  '169.254.170.2',
  '100.100.100.200',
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
    (a === 198 && b === 51 && parts[2] === 100) ||
    (a === 203 && b === 0 && parts[2] === 113) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

function isPrivateIpv6(address: string): boolean {
  const groups = parseIpv6Groups(address)
  if (!groups) return true
  if (groups.every((n) => n === 0)) return true
  if (groups.slice(0, 7).every((n) => n === 0) && groups[7] <= 1) return true
  if ((groups[0] & 0xfe00) === 0xfc00) return true
  if ((groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xffc0) === 0xfec0) return true
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true
  const mapped = embeddedIpv4(address)
  return mapped ? isPrivateIpv4(mapped) : false
}

function isMetadataAddress(address: string): boolean {
  const h = normalizeHost(address)
  if (METADATA_IPV4.has(h) || h === 'fd00:ec2::254') return true
  const mapped = embeddedIpv4(h)
  return mapped !== null && METADATA_IPV4.has(mapped)
}

function isFakeIpv4(address: string): boolean {
  const parts = address.split('.').map(Number)
  return parts.length === 4 && parts[0] === 198 && (parts[1] === 18 || parts[1] === 19)
}

function isLinkLocalIpv6(address: string): boolean {
  const groups = parseIpv6Groups(address)
  if (!groups) return true
  if ((groups[0] & 0xffc0) === 0xfe80) return true
  const mapped = embeddedIpv4(address)
  return mapped !== null && mapped.startsWith('169.254.')
}

function isBlockedAddress(address: string, allowLan: boolean): boolean {
  if (isMetadataAddress(address)) return true
  const family = isIP(address)
  if (family === 4) {
    const privateAddress = isPrivateIpv4(address)
    return allowLan ? address.split('.').slice(0, 2).join('.') === '169.254' : privateAddress
  }
  if (family === 6) {
    if (isLinkLocalIpv6(address)) return true
    const mapped = embeddedIpv4(address)
    if (mapped) return allowLan ? mapped.startsWith('169.254.') : isPrivateIpv4(mapped)
    return allowLan ? false : isPrivateIpv6(address)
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
  const allFakeIpv4 = addresses.every((item) => isFakeIpv4(item.address))
  if (!allowLan && !hostIsIp && allFakeIpv4) {
    addresses = addresses.filter((item) => isFakeIpv4(item.address))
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

function decompressBody(buffer: Buffer, encoding: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const callback = (error: Error | null, result: Buffer) => {
      if (error) reject(error)
      else resolve(result)
    }
    const options = { maxOutputLength: MAX_RESPONSE_BYTES }
    if (encoding === 'identity') resolve(buffer)
    else if (encoding === 'gzip' || encoding === 'x-gzip') gunzip(buffer, options, callback)
    else if (encoding === 'deflate') inflate(buffer, options, callback)
    else if (encoding === 'br') brotliDecompress(buffer, options, callback)
    else if (encoding === 'zstd') zstdDecompress(buffer, options, callback)
    else reject(new Error('UNSUPPORTED_ENCODING'))
  })
}

async function decodeResponseBody(buffer: Buffer, header: string | string[] | undefined): Promise<Buffer> {
  const raw = Array.isArray(header) ? header.join(',') : header || ''
  const encodings = raw.split(',').map((item) => item.trim().toLowerCase()).filter((item) => item && item !== 'identity')
  if (!encodings.length || !buffer.length) return buffer
  let result = buffer
  for (const encoding of encodings.reverse()) {
    result = await decompressBody(result, encoding)
  }
  if (result.length > MAX_RESPONSE_BYTES) throw new Error('RESPONSE_TOO_LARGE')
  return result
}

function requestOnce(
  target: TargetCheck & { ok: true },
  init: RequestInit,
  timeoutMs: number,
): Promise<{ status: number; statusText: string; headers: IncomingHttpHeaders; body: string }> {
  const address = target.addresses[0]
  const requestHeaders = headersToObject(init.headers)
  const method = (init.method || 'GET').toUpperCase()
  const body = typeof init.body === 'string' ? init.body : undefined
  if (body && !requestHeaders['content-length']) requestHeaders['content-length'] = String(Buffer.byteLength(body))
  const requestModule = target.url.protocol === 'https:' ? https : http
  const hostname = normalizeHost(target.url.hostname)
  const options = {
    hostname,
    port: target.url.port || (target.url.protocol === 'https:' ? 443 : 80),
    path: `${target.url.pathname}${target.url.search}`,
    method,
    headers: requestHeaders,
    ...(target.url.protocol === 'https:' && !isIP(hostname) ? { servername: hostname } : {}),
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
    if (init.signal?.aborted) {
      reject(new Error('ABORTED'))
      return
    }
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
      res.on('error', reject)
      res.on('end', () => {
        void decodeResponseBody(Buffer.concat(chunks), res.headers['content-encoding']).then((decoded) => {
          const headers = { ...res.headers }
          if (res.headers['content-encoding']) delete headers['content-encoding']
          delete headers['content-length']
          resolve({
            status: res.statusCode || 0,
            statusText: res.statusMessage || '',
            headers,
            body: decoded.toString('utf8'),
          })
        }).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ERR_BUFFER_TOO_LARGE' || error.message.includes('larger than') || error.message.includes('maxOutputLength')) reject(new Error('RESPONSE_TOO_LARGE'))
          else reject(error)
        })
      })
    })

    const timer = setTimeout(() => req.destroy(new Error('TIMEOUT')), timeoutMs)
    timer.unref()
    const clearTimer = () => clearTimeout(timer)
    const abort = () => req.destroy(new Error('ABORTED'))
    init.signal?.addEventListener('abort', abort, { once: true })
    req.on('close', () => {
      clearTimer()
      init.signal?.removeEventListener('abort', abort)
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('TIMEOUT')))
    req.on('error', (error) => {
      clearTimer()
      reject(error)
    })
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
  let currentInit = init
  const deadline = Date.now() + TOTAL_TIMEOUT_MS

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = await validateTarget(current, options.allowLan === true)
    if (!target.ok) return target
    const remaining = deadline - Date.now()
    if (remaining <= 0) return { ok: false, error: '请求超时' }

    let response: Awaited<ReturnType<typeof requestOnce>>
    try {
      response = await requestOnce(target, currentInit, remaining)
    } catch (error) {
      const message = error instanceof Error ? error.message : '请求失败'
      if (message === 'TIMEOUT') return { ok: false, error: '请求超时' }
      if (message === 'ABORTED') return { ok: false, error: '请求已取消' }
      if (message === 'RESPONSE_TOO_LARGE') return { ok: false, error: '响应超过 2 MB 限制' }
      if (message === 'UNSUPPORTED_ENCODING') return { ok: false, error: '上游使用了不支持的响应压缩格式' }
      return { ok: false, error: `请求失败：${message}` }
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.location
      if (!location) return { ok: true, result: { response: new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers as HeadersInit }), body: '', truncated: false } }
      try {
        current = new URL(location, target.url).toString()
      } catch {
        return { ok: false, error: '重定向地址无效' }
      }
      const method = (currentInit.method || 'GET').toUpperCase()
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        const headers = new Headers(currentInit.headers)
        headers.delete('content-type')
        headers.delete('content-length')
        currentInit = { ...currentInit, method: 'GET', body: undefined, headers }
      }
      continue
    }

    return {
      ok: true,
      result: {
        response: new Response(response.body || null, {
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
