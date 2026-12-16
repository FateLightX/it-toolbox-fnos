import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { AppConfig, FnosSession } from '../types'

const DEFAULT_CONFIG: AppConfig = {
  ai: {
    baseUrl: '',
    model: '',
    apiKey: '',
    timeoutSeconds: 60,
  },
  allowLanTargets: false,
}

let cachedConfig: AppConfig = DEFAULT_CONFIG
let cachedMtime = -1
let cachedPath = ''

function normalizeBaseUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return ''
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return ''
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return ''
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`
}

function normalizeBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') return ['1', 'true', 'on', 'yes'].includes(value.trim().toLowerCase())
  return false
}

function normalizeTimeout(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return DEFAULT_CONFIG.ai.timeoutSeconds
  return Math.min(180, Math.max(10, Math.round(num)))
}

function normalizeConfig(value: unknown): AppConfig {
  const data = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const ai = data.ai && typeof data.ai === 'object' ? (data.ai as Record<string, unknown>) : data

  return {
    ai: {
      baseUrl: normalizeBaseUrl(ai.ai_base_url ?? data.ai_base_url ?? ai.baseUrl),
      model: String(ai.ai_model ?? data.ai_model ?? ai.model ?? '').trim(),
      apiKey: String(ai.ai_api_key ?? data.ai_api_key ?? ai.apiKey ?? '').trim(),
      timeoutSeconds: normalizeTimeout(ai.ai_timeout_seconds ?? data.ai_timeout_seconds ?? ai.timeoutSeconds),
    },
    allowLanTargets: normalizeBoolean(ai.allow_lan_targets ?? data.wizard_allow_lan_targets ?? data.allowLanTargets),
  }
}

export function getConfigPath(): string {
  return process.env.CONFIG_PATH || path.join(process.env.TRIM_PKGETC || '', 'config.json')
}

export async function loadConfig(): Promise<AppConfig> {
  const configPath = getConfigPath()
  if (!configPath) return cachedConfig

  try {
    const stat = await fs.stat(configPath)
    if (configPath === cachedPath && stat.mtimeMs === cachedMtime) return cachedConfig
    const raw = await fs.readFile(configPath, 'utf8')
    cachedConfig = normalizeConfig(JSON.parse(raw))
    cachedMtime = stat.mtimeMs
    cachedPath = configPath
    return cachedConfig
  } catch {
    cachedConfig = {
      ...DEFAULT_CONFIG,
      ai: {
        baseUrl: normalizeBaseUrl(process.env.AI_BASE_URL),
        model: String(process.env.AI_MODEL || '').trim(),
        apiKey: String(process.env.AI_API_KEY || '').trim(),
        timeoutSeconds: normalizeTimeout(process.env.AI_TIMEOUT_SECONDS),
      },
      allowLanTargets: normalizeBoolean(process.env.ALLOW_LAN_TARGETS),
    }
    return cachedConfig
  }
}

export function publicConfig(config: AppConfig, session: FnosSession | null) {
  return {
    aiConfigured: Boolean(config.ai.baseUrl && config.ai.model),
    aiModel: config.ai.model || null,
    lanModeEnabled: config.allowLanTargets,
    canUseLanTargets: Boolean(config.allowLanTargets && session?.isAdmin),
  }
}
