import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { app } from './app'
import { MemoryCache } from './lib/cache'
import { loadConfig } from './lib/config'
import { getSession } from './lib/session'
import { resolveStaticPath, staticHeaders } from './lib/static'
import type { Env } from './types'

const GATEWAY_PREFIX = process.env.GATEWAY_PREFIX || '/app/it-toolbox'
const WWW_DIR = path.resolve(process.env.WWW_DIR || path.join(process.env.TRIM_APPDEST || '', 'www'))
const SOCKET_PATH = process.env.SOCKET_PATH || (process.env.TRIM_APPDEST ? path.join(process.env.TRIM_APPDEST, 'app.sock') : '')
const DEV_PORT = Number(process.env.PORT || 0)
const APP_VERSION = process.env.APP_VERSION || 'dev'
const UPSTREAM_VERSION = process.env.UPSTREAM_VERSION || '1.6.0'
const MAX_BODY_BYTES = 1024 * 1024
const CACHE = new MemoryCache()
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
])

function stripGatewayPrefix(pathname: string): string {
  if (pathname === GATEWAY_PREFIX) return '/'
  if (pathname.startsWith(`${GATEWAY_PREFIX}/`)) return pathname.slice(GATEWAY_PREFIX.length)
  return pathname
}

function headersFromRequest(req: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    const lowerKey = key.toLowerCase()
    if (HOP_BY_HOP_HEADERS.has(lowerKey) || lowerKey.startsWith('proxy-')) continue
    if (Array.isArray(value)) value.forEach((item) => headers.append(key, item))
    else if (value) headers.set(key, value)
  }
  return headers
}

async function readBody(req: IncomingMessage): Promise<ArrayBuffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE')
    chunks.push(buffer)
  }
  if (!chunks.length) return undefined
  const merged = Buffer.concat(chunks)
  return merged.buffer.slice(merged.byteOffset, merged.byteOffset + merged.byteLength) as ArrayBuffer
}

async function serveStatic(pathname: string, res: ServerResponse, method: string): Promise<void> {
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' })
    res.end('Method not allowed')
    return
  }

  const resolved = await resolveStaticPath(WWW_DIR, pathname)
  if (resolved.kind === 'bad') {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Bad request')
    return
  }
  if (resolved.kind === 'not-found') {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Not found')
    return
  }

  try {
    const content = await fs.readFile(resolved.filePath)
    res.writeHead(200, staticHeaders(resolved.filePath))
    if (method !== 'HEAD') res.end(content)
    else res.end()
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Not found')
  }
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let parsed: URL
  try {
    parsed = new URL(req.url || '/', 'http://localhost')
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Bad request')
    return
  }
  const pathname = stripGatewayPrefix(parsed.pathname)

  if (!pathname.startsWith('/api')) {
    await serveStatic(pathname, res, req.method || 'GET')
    return
  }

  try {
    const body = await readBody(req)
    const headers = headersFromRequest(req)
    const requestUrl = `http://localhost${pathname}${parsed.search}`
    const requestInit: RequestInit = { method: req.method || 'GET', headers }
    if (body) requestInit.body = body
    const request = new Request(requestUrl, requestInit)
    const config = await loadConfig()
    const env: Env = {
      CACHE,
      config,
      session: getSession(req.headers),
      appVersion: APP_VERSION,
      upstreamVersion: UPSTREAM_VERSION,
    }
    const response = await app.fetch(request, env)
    const responseHeaders: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value
    })
    responseHeaders['x-content-type-options'] ||= 'nosniff'
    const responseBody = Buffer.from(await response.arrayBuffer())
    res.writeHead(response.status, responseHeaders)
    if ((req.method || 'GET').toUpperCase() === 'HEAD') res.end()
    else res.end(responseBody)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error'
    const status = message === 'BODY_TOO_LARGE' ? 413 : 500
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ success: false, code: status === 413 ? 'BODY_TOO_LARGE' : 'INTERNAL_ERROR', error: status === 413 ? '请求体超过 1 MB 限制' : '服务内部错误' }))
  }
}

const server = createServer((req, res) => {
  void handleRequest(req, res).catch((error) => {
    console.error('[server] unhandled request error:', error)
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: '服务内部错误' }))
    } else {
      res.destroy()
    }
  })
})

let shuttingDown = false
function closeServer() {
  if (shuttingDown) return
  shuttingDown = true
  const forceTimer = setTimeout(() => server.closeAllConnections(), 2000)
  forceTimer.unref()
  server.closeIdleConnections()
  server.close(() => {
    clearTimeout(forceTimer)
    if (SOCKET_PATH) fs.unlink(SOCKET_PATH).catch(() => undefined)
    process.exit(0)
  })
}

process.on('SIGTERM', closeServer)
process.on('SIGINT', closeServer)

if (SOCKET_PATH) {
  fs.unlink(SOCKET_PATH).catch(() => undefined).finally(() => {
    server.listen(SOCKET_PATH, () => {
      console.log(`[server] listening on ${SOCKET_PATH}`)
    })
  })
} else {
  server.listen(DEV_PORT || 8788, '127.0.0.1', () => {
    console.log(`[server] listening on http://127.0.0.1:${DEV_PORT || 8788}`)
  })
}
