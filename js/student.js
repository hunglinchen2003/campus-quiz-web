import { Campus, createPreview } from './campus.js?v=9'
import { readJoinKey } from './firebase-config.js'
import { apiUrl, pageUrl } from './site.js'
import { COLORS, GENDERS, HAIRS, SKINS } from './looks.js?v=5'
import { Clock, Socket } from './net.js'
import { loadJSON, toast } from './dom.js'
import { createAudio } from './sound.js'
import { burst, StageView } from './widgets.js?v=10'

const clock = new Clock()
const sock = new Socket()
const audio = createAudio()
let usingCloud = false
let cloudStudent = null
function send(msg) {
  if (usingCloud && cloudStudent) cloudStudent.send(msg)
  else sock.send(msg)
}
const phone = document.getElementById('phone')
const campus = new Campus(document.getElementById('campus'), clock)
const stage = new StageView(document.getElementById('stage'), {
  mode: 'student',
  clock,
  onPick: (choice) => {
    if (soundOn) audio.lock()
    send({ type: 'student:answer', choice })
  },
  onAsk: (text) => send({ type: 'student:ask', text }),
})

const codeStep = document.getElementById('code-step')
const nickForm = document.getElementById('nick-form')
const joinCard = document.getElementById('join-card')
const play = document.getElementById('play')
const nickInput = document.getElementById('nick')
const selected = { gender: 'other', look: 'short', color: COLORS[0], skin: SKINS[0] }
let code = pathCode()
let token = ''
let joined = false
let joining = false
let soundOn = localStorage.getItem('campus-sound') === 'on'
let resultShown = -1
let lastTick = 0
let prevPhase = ''

function pathCode() {
  const parts = location.pathname.split('/').filter(Boolean)
  if (parts[0] !== 'join' || !parts[1]) return ''
  return parts[1].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
}

function storageKey() {
  return `classroom-student:${code}`
}

function paintMute() {
  document.getElementById('mute').textContent = soundOn ? '關閉音效' : '開啟音效'
}

function paintLooks() {
  const genders = document.getElementById('genders')
  const skins = document.getElementById('skins')
  const colors = document.getElementById('colors')
  const looks = document.getElementById('looks')
  genders.replaceChildren(...GENDERS.map((gender) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = gender.label
    button.className = gender.id === selected.gender ? 'on' : ''
    button.addEventListener('click', () => { selected.gender = gender.id; paintLooks() })
    return button
  }))
  skins.replaceChildren(...SKINS.map((skin) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.style.background = skin
    button.className = skin === selected.skin ? 'on' : ''
    button.setAttribute('aria-label', '膚色')
    button.addEventListener('click', () => { selected.skin = skin; paintLooks() })
    return button
  }))
  colors.replaceChildren(...COLORS.map((color) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.style.background = color
    button.className = color === selected.color ? 'on' : ''
    button.setAttribute('aria-label', '衣服顏色')
    button.addEventListener('click', () => { selected.color = color; paintLooks() })
    return button
  }))
  looks.replaceChildren(...HAIRS.map((look) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = look.id === selected.look ? 'on' : ''
    button.append(createPreview({ look: look.id, color: selected.color, skin: selected.skin, gender: selected.gender }))
    const label = document.createElement('span')
    label.textContent = look.label
    button.append(label)
    button.addEventListener('click', () => { selected.look = look.id; paintLooks() })
    return button
  }))
}

function showNick() {
  joinCard.hidden = false
  codeStep.hidden = true
  nickForm.hidden = false
  play.hidden = true
  phone.classList.remove('joined')
}

async function openNick(nextCode) {
  code = nextCode
  const response = await fetch(apiUrl(`api/rooms/${code}`))
  if (!response.ok) {
    toast('找不到這間校園，請跟老師確認代碼')
    codeStep.hidden = false
    nickForm.hidden = true
    return
  }
  const info = await response.json()
  document.getElementById('join-class').textContent = `${info.className} · ${info.teacherName}`
  showNick()
}

function showPlay(state) {
  joined = true
  joining = false
  phone.classList.add('joined')
  phone.dataset.phase = state.phase
  joinCard.hidden = true
  play.hidden = false
  document.getElementById('me-name').textContent = state.me.nickname
  document.getElementById('me-score').textContent = `${state.me.score} 分`
  const ranked = state.phase === 'stats' || state.phase === 'finished' || state.me.score > 0
  document.getElementById('me-rank').textContent = ranked && state.me.rank ? `第 ${state.me.rank} 名` : ''
  document.title = `${state.me.nickname} · ${state.className}`
}

function takeMessage(msg) {
  if (msg.type === 'open') {
    if (token && code) sock.send({ type: 'student:resume', code, token })
    return
  }
  if (msg.type === 'welcome' && msg.role === 'student') {
    token = msg.token
    code = msg.code
    localStorage.setItem(storageKey(), JSON.stringify({ token, code }))
    return
  }
  if (msg.type === 'state') {
    if (!msg.state.me) {
      if (msg.state.className) document.getElementById('join-class').textContent = `${msg.state.className} · ${msg.state.teacherName}`
      return
    }
    clock.sync(msg.state.serverNow)
    showPlay(msg.state)
    campus.sync(msg.state, { showQR: false, highlightId: msg.state.me.id })
    stage.paint(msg.state)
    if (msg.state.phase === 'stats' && msg.state.question && resultShown !== msg.state.question.index) {
      resultShown = msg.state.question.index
      if (msg.state.me.lastCorrect === true) {
        burst()
        if (soundOn) audio.ok()
      } else if (msg.state.me.lastCorrect === false && soundOn) audio.bad()
    }
    if (msg.state.phase === 'question' && prevPhase === 'countdown' && soundOn) audio.go()
    prevPhase = msg.state.phase
    return
  }
  if (msg.type === 'toast') toast(msg.message)
  if (msg.type === 'error') {
    joining = false
    toast(msg.message)
    if (msg.code === 'NEED_JOIN' || msg.code === 'NAME') {
      localStorage.removeItem(storageKey())
      token = ''
      if (code && !usingCloud) openNick(code)
      else showNick()
    }
    if (msg.code === 'NO_ROOM') {
      localStorage.removeItem(storageKey())
      token = ''
      codeStep.hidden = false
      nickForm.hidden = true
      joinCard.hidden = false
    }
  }
}
sock.on((msg) => {
  if (!usingCloud) takeMessage(msg)
})

document.getElementById('code-go').addEventListener('click', () => {
  const next = document.getElementById('code-input').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
  if (next.length < 4) return toast('代碼是 4 個字')
  location.href = pageUrl(`join/${next}`)
})
nickForm.addEventListener('submit', (event) => {
  event.preventDefault()
  if (joining) return
  const nickname = nickInput.value.trim()
  if (!nickname) return
  joining = true
  audio.unlock()
  send({ type: 'student:join', code, nickname, ...selected })
})
nickInput.addEventListener('input', () => {
  const name = nickInput.value.trim()
  nickForm.querySelector('button[type="submit"]').textContent = name ? `以「${name}」走進校園` : '走進校園'
})
document.getElementById('mute').addEventListener('click', () => {
  soundOn = !soundOn
  localStorage.setItem('campus-sound', soundOn ? 'on' : 'off')
  if (soundOn) audio.unlock()
  paintMute()
})
document.getElementById('leave').addEventListener('click', () => {
  if (!confirm('離開後這次的分數會消失。確定嗎？')) return
  if (usingCloud) {
    cloudStudent?.send({ type: 'student:leave' }).finally(() => location.reload())
    return
  }
  sock.send({ type: 'student:leave' })
  localStorage.removeItem(storageKey())
  location.href = code ? pageUrl(`join/${code}`) : pageUrl('join')
})

setInterval(() => {
  if (!latestPhaseIsCountdown()) return
  const state = stage.state
  if (!state || state.phase !== 'countdown') return
  const left = Math.ceil((state.phaseAt + 3000 - clock.now()) / 1000)
  if (left !== lastTick && left >= 1 && left <= 3) {
    lastTick = left
    if (soundOn) audio.tick()
  }
}, 200)

function latestPhaseIsCountdown() {
  return stage.state?.phase === 'countdown'
}

async function bootCloud(key) {
  usingCloud = true
  code = key.code
  showNick()
  document.getElementById('join-class').textContent = '正在連上 Firebase'
  try {
    const { CloudStudent } = await import('./cloud.js?v=19')
    cloudStudent = new CloudStudent(key)
    cloudStudent.on(takeMessage)
    await cloudStudent.start()
  } catch (err) {
    joining = false
    toast(err.message || 'Firebase 沒有連上')
  }
}

paintMute()
paintLooks()
const cloudKey = readJoinKey(location.hash.replace(/^#/, ''))
if (location.hash.includes('CQ1.') && !cloudKey) toast('這組 Firebase 連結不完整')
if (cloudKey) {
  bootCloud(cloudKey)
} else if (!code) {
  codeStep.hidden = false
  nickForm.hidden = true
} else {
  const saved = loadJSON(storageKey())
  if (saved?.token) {
    token = saved.token
    joinCard.hidden = true
    toast('正在進入校園')
  } else {
    openNick(code)
  }
}
