import { promises as fs } from 'node:fs'
import path from 'node:path'

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

export type StaticResolution =
  | { kind: 'file'; filePath: string }
  | { kind: 'bad' }
  | { kind: 'not-found' }

async function fallbackToIndex(root: string, relative: string): Promise<StaticResolution> {
  if (path.extname(relative)) return { kind: 'not-found' }
  const indexPath = path.join(root, 'index.html')
  try {
    const stat = await fs.stat(indexPath)
    return stat.isFile() ? { kind: 'file', filePath: indexPath } : { kind: 'not-found' }
  } catch {
    return { kind: 'not-found' }
  }
}

export async function resolveStaticPath(wwwDir: string, pathname: string): Promise<StaticResolution> {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return { kind: 'bad' }
  }

  const root = path.resolve(wwwDir)
  const relative = decoded.replace(/^\/+/, '')
  const candidate = path.resolve(root, relative || 'index.html')
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    return { kind: 'bad' }
  }

  try {
    const stat = await fs.stat(candidate)
    if (stat.isFile()) return { kind: 'file', filePath: candidate }
    if (stat.isDirectory()) {
      const indexPath = path.join(candidate, 'index.html')
      try {
        const indexStat = await fs.stat(indexPath)
        if (indexStat.isFile()) return { kind: 'file', filePath: indexPath }
      } catch {
        /* 目录缺少入口文件时按缺失资源处理 */
      }
      return { kind: 'not-found' }
    }
    return { kind: 'not-found' }
  } catch {
    return fallbackToIndex(root, relative)
  }
}

export function staticHeaders(filePath: string): Record<string, string> {
  const ext = path.extname(filePath).toLowerCase()
  const headers: Record<string, string> = {
    'content-type': MIME_TYPES[ext] || 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
  }
  if (filePath.endsWith('index.html')) headers['cache-control'] = 'no-cache'
  else if (filePath.includes(`${path.sep}assets${path.sep}`) || filePath.includes(`${path.sep}tools${path.sep}`)) {
    headers['cache-control'] = 'public, max-age=31536000, immutable'
  } else {
    headers['cache-control'] = 'public, max-age=3600'
  }
  return headers
}
