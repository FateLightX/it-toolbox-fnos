// @vitest-environment node
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveStaticPath, staticHeaders } from '../../server/lib/static'

let root = ''

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'it-toolbox-static-'))
  await fs.mkdir(path.join(root, 'assets'), { recursive: true })
  await fs.writeFile(path.join(root, 'index.html'), '<!doctype html>')
  await fs.writeFile(path.join(root, 'assets', 'app.js'), 'console.log(1)')
})

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

describe('静态资源解析', () => {
  it('根路径和 SPA 路由回退到 index.html', async () => {
    expect(await resolveStaticPath(root, '/')).toEqual({ kind: 'file', filePath: path.join(root, 'index.html') })
    expect(await resolveStaticPath(root, '/tool/json-formatter')).toEqual({ kind: 'file', filePath: path.join(root, 'index.html') })
  })

  it('存在资源直接返回，缺失带扩展名资源返回 404', async () => {
    expect(await resolveStaticPath(root, '/assets/app.js')).toEqual({ kind: 'file', filePath: path.join(root, 'assets', 'app.js') })
    expect(await resolveStaticPath(root, '/assets/missing.js')).toEqual({ kind: 'not-found' })
    expect(await resolveStaticPath(root, '/assets/')).toEqual({ kind: 'not-found' })
  })

  it('拒绝目录穿越与畸形编码', async () => {
    expect(await resolveStaticPath(root, '/%2e%2e/package.json')).toEqual({ kind: 'bad' })
    expect(await resolveStaticPath(root, '/%E0%A4%A')).toEqual({ kind: 'bad' })
  })

  it('哈希资源长期缓存，index 不缓存', () => {
    expect(staticHeaders(path.join(root, 'index.html'))['cache-control']).toBe('no-cache')
    expect(staticHeaders(path.join(root, 'assets', 'app.js'))['cache-control']).toContain('immutable')
  })
})
