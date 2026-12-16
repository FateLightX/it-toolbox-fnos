import { afterEach, describe, expect, it, vi } from 'vitest'
import { app } from '../../server/app'
import { MemoryCache } from '../../server/lib/cache'
import { publicConfig } from '../../server/lib/config'
import { getSession } from '../../server/lib/session'
import type { AppConfig, Env } from '../../server/types'

const config: AppConfig = {
  ai: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder', apiKey: '', timeoutSeconds: 60 },
  allowLanTargets: true,
}

type ConfigOverrides = Partial<Omit<AppConfig, 'ai'>> & { ai?: Partial<AppConfig['ai']> }

function env(session: Env['session'], overrides: ConfigOverrides = {}): Env {
  return {
    CACHE: new MemoryCache(),
    config: {
      ...config,
      ...overrides,
      ai: { ...config.ai, ...overrides.ai },
    },
    session,
    appVersion: '1.6.0',
    upstreamVersion: '1.6.0',
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fnOS server app', () => {
  it('健康检查不要求登录态', async () => {
    const response = await app.fetch(new Request('http://localhost/api/health'), env(null))
    expect(response.status).toBe(200)
    const data = await response.json() as { ok: boolean; appVersion: string; nodeVersion: string }
    expect(data.ok).toBe(true)
    expect(data.appVersion).toBe('1.6.0')
    expect(data.nodeVersion).toBe(process.version)
  })

  it('受保护 API 缺少网关用户时返回 401', async () => {
    const response = await app.fetch(new Request('http://localhost/api/session'), env(null))
    expect(response.status).toBe(401)
  })

  it('读取网关用户和公开配置', async () => {
    const session = { uid: '1000', username: 'admin', isAdmin: true }
    const sessionResponse = await app.fetch(new Request('http://localhost/api/session'), env(session))
    expect(sessionResponse.status).toBe(200)
    expect(await sessionResponse.json()).toEqual({ success: true, data: session })

    const configResponse = await app.fetch(new Request('http://localhost/api/config/public'), env(session))
    expect(await configResponse.json()).toEqual({ success: true, data: publicConfig(config, session) })
  })

  it('会话 Header 解析管理员身份', () => {
    expect(getSession({ 'x-trim-userid': '1000', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true' })).toEqual({
      uid: '1000',
      username: 'admin',
      isAdmin: true,
    })
  })
})

describe('AI 调用策略', () => {
  const admin = { uid: '1000', username: 'admin', isAdmin: true }
  const request = () => new Request('http://localhost/api/ai/explain', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'const a = 1' }),
  })

  it('首个候选端点 404 时再尝试第二个端点', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/api/chat/completions')) {
        return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: '解释结果' } }] }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const response = await app.fetch(request(), env(admin, { ai: { baseUrl: 'https://ai.example.com/api' } }))
    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://ai.example.com/api/v1/chat/completions')
  })

  it('HTTP 500 不重复尝试候选端点', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'upstream down' } }), { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)

    const response = await app.fetch(request(), env(admin, { ai: { baseUrl: 'https://ai.example.com/api' } }))
    expect(response.status).toBe(502)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String((await response.json() as { error: string }).error)).toContain('HTTP 500')
  })

  it('非 JSON 响应直接返回可读错误', async () => {
    const fetchMock = vi.fn(async () => new Response('<html>gateway error</html>', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const response = await app.fetch(request(), env(admin))
    expect(response.status).toBe(502)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String((await response.json() as { error: string }).error)).toContain('非 JSON')
  })

  it('配置为完整 chat/completions 地址时不再重复拼接路径', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const response = await app.fetch(request(), env(admin, {
      ai: { baseUrl: 'https://ai.example.com/v1/chat/completions' },
    }))
    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://ai.example.com/v1/chat/completions')
  })
})

describe('汇率参数校验', () => {
  const admin = { uid: '1000', username: 'admin', isAdmin: true }

  it.each(['../x', 'US', 'USDT'])('非法币种码 %s 返回 400 且不请求上游', async (currency) => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const response = await app.fetch(new Request(`http://localhost/api/exchange?from=${encodeURIComponent(currency)}`), env(admin))
    expect(response.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['Infinity', '1abc', '-1'])('非法金额 %s 返回 400', async (amount) => {
    const response = await app.fetch(new Request(`http://localhost/api/exchange?amount=${amount}`), env(admin))
    expect(response.status).toBe(400)
  })
})
