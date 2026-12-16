import { describe, expect, it } from 'vitest'
import { validateTarget } from '../../server/lib/ssrf'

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
})
