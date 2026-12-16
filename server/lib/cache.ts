interface CacheEntry {
  value: string
  expiresAt: number
}

export class MemoryCache {
  private readonly entries = new Map<string, CacheEntry>()

  constructor(private readonly maxEntries = 256) {}

  async get(key: string): Promise<string | null> {
    const entry = this.entries.get(key)
    if (!entry) return null
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key)
      return null
    }
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  async put(key: string, value: string, options: { expirationTtl?: number } = {}): Promise<void> {
    const ttl = Math.max(1, options.expirationTtl ?? 300)
    this.entries.delete(key)
    this.entries.set(key, { value, expiresAt: Date.now() + ttl * 1000 })

    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next()
      if (oldest.done) break
      this.entries.delete(oldest.value)
    }
  }
}
