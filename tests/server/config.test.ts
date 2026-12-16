// @vitest-environment node
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadConfig } from '../../server/lib/config'

const previousConfigPath = process.env.CONFIG_PATH
const dirs: string[] = []

afterEach(async () => {
  if (previousConfigPath === undefined) delete process.env.CONFIG_PATH
  else process.env.CONFIG_PATH = previousConfigPath
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function writeConfig(content: unknown): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'it-toolbox-config-'))
  dirs.push(dir)
  const file = path.join(dir, 'config.json')
  await fs.writeFile(file, JSON.stringify(content))
  return file
}

describe('应用配置解析', () => {
  it('正确解析字符串布尔值并规范化 AI Base URL', async () => {
    process.env.CONFIG_PATH = await writeConfig({
      ai: { baseUrl: 'https://api.example.com/v1/', model: 'demo', apiKey: 'k', timeoutSeconds: 60 },
      allowLanTargets: 'false',
    })
    const config = await loadConfig()
    expect(config.allowLanTargets).toBe(false)
    expect(config.ai.baseUrl).toBe('https://api.example.com/v1')
  })

  it('拒绝带查询参数或账号信息的 AI Base URL', async () => {
    process.env.CONFIG_PATH = await writeConfig({
      ai: { baseUrl: 'https://demo@api.example.com/v1?x=1', model: 'demo' },
      allowLanTargets: 'true',
    })
    const config = await loadConfig()
    expect(config.allowLanTargets).toBe(true)
    expect(config.ai.baseUrl).toBe('')
  })
})
