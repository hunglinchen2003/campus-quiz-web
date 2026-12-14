import { Campus } from './campus.js?v=9'
import { readJoinKey } from './firebase-config.js'
import { Clock, Socket } from './net.js'
import { loadJSON, toast } from './dom.js'
import { StageView } from './widgets.js?v=10'

const parts = location.pathname.split('/').filter(Boolean)
const code = (parts[0] === 'board' && parts[1] ? parts[1] : '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
const saved = loadJSON('classroom-host')
const missing = document.getElementById('missing')
const app = document.getElementById('app')

function showMissing() {
  app.hidden = true
  missing.hidden = false
}

const cloudKey = readJoinKey(location.hash.replace(/^#/, ''))

function paintBoard(state, clock, campus, stage) {
  clock.sync(state.serverNow)
  campus.sync(state, { showQR: true })
  stage.paint(state)
  document.getElementById('top-class').textContent = state.className
  document.getElementById('top-code').textContent = state.code
  document.getElementById('top-count').textContent = `${state.onlineCount} 人`
  document.title = `${state.className} · 投影`
}

if (cloudKey) {
  app.hidden = false
  missing.hidden = true
  const clock = new Clock()
  const campus = new Campus(document.getElementById('campus'), clock)
  const stage = new StageView(document.getElementById('stage'), { mode: 'board', clock })
  const { CloudWatch } = await import('./cloud.js?v=19')
  const watch = new CloudWatch(cloudKey)
  watch.on((msg) => {
    if (msg.type === 'state') {
      app.hidden = false
      missing.hidden = true
      paintBoard(msg.state, clock, campus, stage)
    }
    if (msg.type === 'error' && msg.code === 'NO_ROOM') showMissing()
  })
  watch.start().catch((err) => {
    toast(err.message || 'Firebase 沒有連上')
    showMissing()
  })
  document.getElementById('full-btn').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else document.documentElement.requestFullscreen().catch(() => {})
  })
} else if (!saved?.token || !code || saved.code !== code) {
  showMissing()
} else {
  app.hidden = false
  missing.hidden = true
  const clock = new Clock()
  const campus = new Campus(document.getElementById('campus'), clock)
  const stage = new StageView(document.getElementById('stage'), { mode: 'board', clock })
  const sock = new Socket()
  sock.on((msg) => {
    if (msg.type === 'open') sock.send({ type: 'host:resume', code, token: saved.token, as: 'board' })
    if (msg.type === 'state') paintBoard(msg.state, clock, campus, stage)
    if (msg.type === 'error') {
      toast(msg.message)
      if (msg.code === 'NO_ROOM') showMissing()
    }
  })
  document.getElementById('full-btn').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else document.documentElement.requestFullscreen().catch(() => {})
  })
}
