import type { IncomingHttpHeaders } from 'node:http'
import type { FnosSession } from '../types'

function headerValue(headers: IncomingHttpHeaders, name: string): string {
  const value = headers[name]
  return Array.isArray(value) ? value[0] || '' : value || ''
}

export function getSession(headers: IncomingHttpHeaders): FnosSession | null {
  const uid = headerValue(headers, 'x-trim-userid').trim()
  const username = headerValue(headers, 'x-trim-username').trim()
  const isAdmin = headerValue(headers, 'x-trim-isadmin').trim() === 'true'

  if (uid) return { uid, username: username || uid, isAdmin }

  const allowLocal = process.env.NODE_ENV === 'development' || process.env.ALLOW_LOCAL_SESSION === '1'
  if (allowLocal) return { uid: 'local', username: 'local', isAdmin: true }
  return null
}
