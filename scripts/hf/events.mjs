export class EventBus {
  constructor() {
    this.listeners = new Set()
  }

  subscribe(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(type, payload = {}) {
    const event = { type, time: new Date().toISOString(), ...payload }
    for (const listener of this.listeners) {
      try { listener(event) } catch { /* 不让订阅者影响核心流程 */ }
    }
    return event
  }
}
