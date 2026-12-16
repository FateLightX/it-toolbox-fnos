import { describe, expect, it } from 'vitest'
import { app } from '../../server/app'
import { MemoryCache } from '../../server/lib/cache'
import { publicConfig } from '../../server/lib/config'
import { getSession } from '../../server/lib/session'
import type { AppConfig, Env } from '../../server/types'

const config: AppConfig = {
  ai: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder', apiKey: '', timeoutSeconds: 60 },
  allowLanTargets: true,
}

function env(session: Env['session']): Env {
  return {
    CACHE: new MemoryCache(),
    config,
    session,
    appVersion: '1.6.0',
    upstreamVersion: '1.6.0',
  }
}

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
