import { initialDemoState } from './fixtures'
import type { DemoState } from './model'

export const DEMO_STORAGE_KEY = 'osgestor.demo.state.v2'
export const DEMO_STORAGE_VERSION = 2

export interface DemoStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function browserStorage(): DemoStorageLike | null {
  if (typeof window === 'undefined') return null
  try { return window.localStorage } catch { return null }
}

export class DemoStore {
  private state: DemoState
  private readonly storage: DemoStorageLike | null

  constructor(storage: DemoStorageLike | null = browserStorage()) {
    this.storage = storage
    this.state = this.load()
  }

  snapshot(): DemoState { return clone(this.state) }

  update(mutator: (state: DemoState) => void): DemoState {
    const next = this.snapshot()
    mutator(next)
    this.state = next
    this.persist()
    return this.snapshot()
  }

  reset(): DemoState {
    this.state = initialDemoState()
    this.persist()
    return this.snapshot()
  }

  private load(): DemoState {
    if (!this.storage) return initialDemoState()
    try {
      const parsed = JSON.parse(this.storage.getItem(DEMO_STORAGE_KEY) || 'null') as DemoState | null
      if (
        parsed?.version === DEMO_STORAGE_VERSION &&
        Array.isArray(parsed.projects) &&
        Array.isArray(parsed.orders) &&
        Array.isArray(parsed.serviceOrders) &&
        Array.isArray(parsed.imports) &&
        parsed.accounting &&
        parsed.fuel &&
        parsed.lotations
      ) return parsed
    } catch { /* restaura a fixture quando o armazenamento estiver corrompido */ }
    return initialDemoState()
  }

  private persist(): void {
    try { this.storage?.setItem(DEMO_STORAGE_KEY, JSON.stringify(this.state)) } catch { /* armazenamento indisponível não habilita rede */ }
  }
}

export const demoStore = new DemoStore()
export const resetDemoState = (): DemoState => demoStore.reset()
