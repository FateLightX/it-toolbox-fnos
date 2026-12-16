// @vitest-environment node
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { safeFetch, validateTarget } from '../../server/lib/ssrf'

let server: http.Server | null = null

afterEach(async () => {
  if (!server) return
  await new Promise<void>((resolve) => server?.close(() => resolve()))
  server = null
})

describe('网络目标安全校验', () => {
  it('默认拒绝回环地址', async () => {
    const result = await validateTarget('http://127.0.0.1:8080', false)
    expect(result.ok).toBe(false)
  })

  it('管理员局域网模式允许 RFC1918 或回环地址', async () => {
    const result = await validateTarget('http://127.0.0.1:8080', true)
    expect(result.ok).toBe(true)
  })

  it('云元数据地址在管理员模式下仍被拒绝', async () => {
    const result = await validateTarget('http://169.254.169.254/latest/meta-data', true)
    expect(result.ok).toBe(false)
  })

  it('拒绝非 HTTP 协议', async () => {
    const result = await validateTarget('file:///etc/passwd', true)
    expect(result.ok).toBe(false)
  })

  it.each([
    'http://[::ffff:7f00:1]/',
    'http://[::ffff:a00:1]/',
    'http://[64:ff9b::7f00:1]/',
    'http://[fc00::1]/',
    'http://198.18.0.1/',
  ])('拒绝 IPv6 映射、NAT64、ULA 和直连 fake-IP：%s', async (url) => {
    const result = await validateTarget(url, false)
    expect(result.ok).toBe(false)
  })

  it('管理员局域网模式仍拒绝映射后的云元数据地址', async () => {
    const result = await validateTarget('http://[::ffff:a9fe:a9fe]/', true)
    expect(result.ok).toBe(false)
  })

  it('管理员局域网模式允许 ULA 地址', async () => {
    const result = await validateTarget('http://[fc00::1]/', true)
    expect(result.ok).toBe(true)
  })

  it('支持解压 gzip 响应并移除已解压的编码头', async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/gzip') {
        res.writeHead(200, { 'content-encoding': 'gzip', 'content-type': 'text/plain' })
        res.end(gzipSync('hello'))
        return
      }
      res.writeHead(404)
      res.end()
    })
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port

    const result = await safeFetch(`http://127.0.0.1:${port}/gzip`, {}, { allowLan: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.result.body).toBe('hello')
    expect(result.result.response.headers.get('content-encoding')).toBeNull()
  })

  it('拒绝解压后超过 2 MB 的 gzip 响应', async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-encoding': 'gzip' })
      res.end(gzipSync(Buffer.alloc(3 * 1024 * 1024)))
    })
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port

    const result = await safeFetch(`http://127.0.0.1:${port}/large-gzip`, {}, { allowLan: true })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain('2 MB')
  })

  it('302 重定向将 POST 降级为 GET 并丢弃请求体', async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: '/target' })
        res.end()
        return
      }
      let body = ''
      req.on('data', (chunk) => { body += String(chunk) })
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'text/plain' })
        res.end(`${req.method}:${body}`)
      })
    })
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as AddressInfo).port

    const result = await safeFetch(
      `http://127.0.0.1:${port}/redirect`,
      { method: 'POST', body: 'payload' },
      { allowLan: true },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.result.body).toBe('GET:')
  })
})
