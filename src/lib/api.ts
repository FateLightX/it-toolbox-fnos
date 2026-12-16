export interface FnosSession {
  uid: string
  username: string
  isAdmin: boolean
}

export interface PublicConfig {
  aiConfigured: boolean
  aiModel: string | null
  lanModeEnabled: boolean
  canUseLanTargets: boolean
}

export const appBasePath = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')

export function apiUrl(path: string): string {
  return `${appBasePath}/api/${path.replace(/^\//, '')}`
}

export async function fetchSession(): Promise<FnosSession | null> {
  try {
    const response = await fetch(apiUrl('/session'), { cache: 'no-store' })
    if (!response.ok) return null
    const data = await response.json() as { success?: boolean; data?: FnosSession }
    return data.success && data.data ? data.data : null
  } catch {
    return null
  }
}

export async function fetchPublicConfig(): Promise<PublicConfig | null> {
  try {
    const response = await fetch(apiUrl('/config/public'), { cache: 'no-store' })
    if (!response.ok) return null
    const data = await response.json() as { success?: boolean; data?: PublicConfig }
    return data.success && data.data ? data.data : null
  } catch {
    return null
  }
}

export function openInBrowser(): void {
  const url = `${window.location.origin}${appBasePath}/`
  window.open(url, '_blank', 'noopener,noreferrer')
}
