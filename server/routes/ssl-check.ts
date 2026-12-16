import { Hono } from 'hono'
import { isIP } from 'node:net'
import tls from 'node:tls'
import { X509Certificate } from 'node:crypto'
import type { Env } from '../types'
import { validateTarget } from '../lib/ssrf'

export const sslCheckRoute = new Hono<{ Bindings: Env }>()

interface SslResult {
  domain: string
  valid: boolean
  issuer: string
  subject: string
  validFrom: string
  validTo: string
  daysRemaining: number
  serialNumber: string
  signatureAlgorithm: string
  sans: string[]
  error?: string
  source: string
}

function inspectCertificate(domain: string, host: string, port: number, allowLan: boolean): Promise<SslResult> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port,
      servername: isIP(domain) ? undefined : domain,
      rejectUnauthorized: !allowLan,
      timeout: 8000,
    }, () => {
      try {
        const peer = socket.getPeerX509Certificate()
        if (!peer) throw new Error('未能读取 TLS 证书')
        const cert = peer as X509Certificate & { signatureAlgorithm?: string }
        const validToDate = new Date(cert.validTo)
        const daysRemaining = Math.ceil((validToDate.getTime() - Date.now()) / 86400000)
        const sans = String(cert.subjectAltName || '')
          .split(', ')
          .map((item) => item.replace(/^(DNS|IP Address):/, '').trim())
          .filter(Boolean)
        resolve({
          domain,
          valid: socket.authorized && daysRemaining > 0,
          issuer: String(cert.issuer || ''),
          subject: String(cert.subject || ''),
          validFrom: new Date(cert.validFrom).toISOString(),
          validTo: validToDate.toISOString(),
          daysRemaining,
          serialNumber: String(cert.serialNumber || ''),
          signatureAlgorithm: String(cert.signatureAlgorithm || ''),
          sans: sans.length ? sans : [domain],
          error: socket.authorized ? undefined : '证书链不受信任或证书已过期',
          source: allowLan && !socket.authorized ? 'direct TLS (untrusted)' : 'direct TLS',
        })
      } catch (error) {
        reject(error)
      } finally {
        socket.destroy()
      }
    })

    socket.setTimeout(8000, () => socket.destroy(new Error('TLS 连接超时')))
    socket.on('error', reject)
  })
}

sslCheckRoute.get('/', async (c) => {
  const rawDomain = c.req.query('domain')?.trim()
  if (!rawDomain) return c.json({ success: false, error: 'domain is required' }, 400)

  const domain = rawDomain.replace(/^https?:\/\//i, '').split('/')[0].toLowerCase()
  const allowLan = Boolean(c.env.config.allowLanTargets && c.env.session?.isAdmin)
  const target = await validateTarget(`https://${domain}`, allowLan)
  if (!target.ok) return c.json({ success: false, code: 'BLOCKED_TARGET', error: target.error }, 400)

  const hostname = target.url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  const port = Number(target.url.port || 443)
  const cacheKey = `ssl:${allowLan ? 'lan' : 'public'}:${hostname}:${port}`
  const cached = await c.env.CACHE.get(cacheKey)
  if (cached) return c.json({ ...JSON.parse(cached), cached: true })

  try {
    const address = target.addresses[0]
    const result = await inspectCertificate(hostname, address.address, port, allowLan)
    await c.env.CACHE.put(cacheKey, JSON.stringify(result), { expirationTtl: 3600 }).catch(() => undefined)
    return c.json(result)
  } catch (error) {
    return c.json({
      success: false,
      code: 'TLS_CHECK_FAILED',
      error: `TLS 连接失败：${(error as Error).message}`,
    }, 502)
  }
})
