import { Hono } from 'hono'
import type { Env } from './types'
import { aiRoute } from './routes/ai'
import { dnsRoute } from './routes/dns'
import { exchangeRoute } from './routes/exchange'
import { headersCheckRoute } from './routes/headers-check'
import { ipRoute } from './routes/ip'
import { proxyRoute } from './routes/proxy'
import { sslCheckRoute } from './routes/ssl-check'
import { whoisRoute } from './routes/whois'
import { publicConfig } from './lib/config'

export const app = new Hono<{ Bindings: Env }>()

app.use('/api/*', async (c, next) => {
  if (c.req.path === '/api/health') return next()
  if (!c.env.session) {
    return c.json({ success: false, code: 'UNAUTHORIZED', error: '需要 fnOS 登录态' }, 401)
  }
  await next()
})

app.get('/api/health', (c) => c.json({
  ok: true,
  appVersion: c.env.appVersion,
  upstreamVersion: c.env.upstreamVersion,
  nodeVersion: process.version,
}))

app.get('/api/session', (c) => c.json({ success: true, data: c.env.session }))

app.get('/api/config/public', (c) => c.json({
  success: true,
  data: publicConfig(c.env.config, c.env.session),
}))

app.route('/api/ip', ipRoute)
app.route('/api/dns', dnsRoute)
app.route('/api/exchange', exchangeRoute)
app.route('/api/proxy', proxyRoute)
app.route('/api/whois', whoisRoute)
app.route('/api/ssl-check', sslCheckRoute)
app.route('/api/headers-check', headersCheckRoute)
app.route('/api/ai', aiRoute)

app.notFound((c) => c.json({ success: false, code: 'NOT_FOUND', error: '接口不存在' }, 404))

app.onError((err, c) => {
  console.error('[api] unhandled error:', err)
  return c.json({ success: false, code: 'INTERNAL_ERROR', error: '服务内部错误，请稍后重试' }, 500)
})
