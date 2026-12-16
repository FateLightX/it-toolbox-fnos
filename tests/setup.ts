import { vi } from 'vitest'

// Node.js 26 exposes a built-in localStorage placeholder that can shadow happy-dom in tests.
const storageData = new Map<string, string>()
const memoryStorage: Storage = {
  get length() { return storageData.size },
  clear() { storageData.clear() },
  getItem(key) { return storageData.get(String(key)) ?? null },
  key(index) { return Array.from(storageData.keys())[index] ?? null },
  removeItem(key) { storageData.delete(String(key)) },
  setItem(key, value) { storageData.set(String(key), String(value)) },
}

Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage, configurable: true })
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', { value: memoryStorage, configurable: true })
}

// happy-dom 未实现 matchMedia，主题逻辑依赖它
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  })
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

// 固定随机源，避免生成器测试抖动
let uuidCounter = 0
if (!globalThis.crypto) {
  Object.defineProperty(globalThis, 'crypto', { value: {} })
}
if (!globalThis.crypto.randomUUID) {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: () => {
      uuidCounter += 1
      return `00000000-0000-4000-8000-${String(uuidCounter).padStart(12, '0')}`
    },
  })
}
