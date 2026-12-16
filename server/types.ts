export interface CacheLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

export interface FnosSession {
  uid: string
  username: string
  isAdmin: boolean
}

export interface AiConfig {
  baseUrl: string
  model: string
  apiKey: string
  timeoutSeconds: number
}

export interface AppConfig {
  ai: AiConfig
  allowLanTargets: boolean
}

export interface Env {
  CACHE: CacheLike
  config: AppConfig
  session: FnosSession | null
  appVersion: string
  upstreamVersion: string
}

export type FetchOptions = {
  allowLan?: boolean
}
