export class Clock {
  constructor() {
    this.offset = 0
    this.ready = false
  }

  sync(serverNow) {
    const sample = serverNow - Date.now()
    this.offset = this.ready ? this.offset * 0.75 + sample * 0.25 : sample
    this.ready = true
  }

  now() {
    return Date.now() + this.offset
  }
}

export class Socket {
  constructor() {
    this.handlers = new Set()
    this.queue = []
    this.stopped = false
    this.connect()
  }

  connect() {
    if (this.stopped) return
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
    this.ws = new WebSocket(`${proto}//${location.host}/ws`)
    this.ws.onopen = () => {
      const queued = this.queue.splice(0)
      for (const raw of queued) this.ws.send(raw)
      this.emit({ type: 'open' })
    }
    this.ws.onmessage = (event) => {
      try {
        this.emit(JSON.parse(event.data))
      } catch {
        /* ignore malformed payloads */
      }
    }
    this.ws.onclose = () => {
      this.queue = []
      this.emit({ type: 'close' })
      if (this.stopped) return
      this.timer = setTimeout(() => this.connect(), 900)
    }
    this.ws.onerror = () => {}
  }

  send(obj) {
    const raw = JSON.stringify(obj)
    if (this.ws && this.ws.readyState === 1) this.ws.send(raw)
    else this.queue.push(raw)
  }

  on(fn) {
    this.handlers.add(fn)
    return () => this.handlers.delete(fn)
  }

  emit(msg) {
    for (const fn of this.handlers) fn(msg)
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    this.ws?.close()
  }
}
