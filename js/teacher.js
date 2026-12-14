import { Campus } from './campus.js?v=9'
import { SAMPLE_SETS } from './samples.js'
import { Clock, Socket } from './net.js?v=7'
import { el, loadJSON, toast } from './dom.js'
import { StageView } from './widgets.js?v=9'
import { loadFirebaseSettings, parseFirebaseConfig, readJoinKey, saveFirebaseSettings } from './firebase-config.js?v=2'
import { apiUrl, pageUrl } from './site.js'

const clock = new Clock()
const sock = new Socket()
let cloud = null
let webOnly = false
let campus = null
let stage = null
let entered = false
let connected = false
let latest = null
let session = null
let editorTouched = false
let metaReady = false
let llmReady = false
let lastPhase = ''
const fields = []

const boot = document.getElementById('boot')
const app = document.getElementById('app')
const connPill = document.getElementById('conn-pill')
const resumeBtn = document.getElementById('resume-btn')

function paintConn() {
  connPill.textContent = connected ? '已連線' : '重新連線中'
  connPill.classList.toggle('bad', !connected)
}

function sendHost(msg) {
  if ((msg?.type === 'host:setLlm' || msg?.type === 'host:testLlm') && msg.provider === 'google' && !cloud) {
    toast('Google 帳號的 Gemini 要先用 Firebase 開課')
    const node = document.getElementById('llm-test-result')
    if (msg.type === 'host:testLlm' && node) node.textContent = '請先用 Firebase 建立校園'
    return
  }
  if (cloud) {
    Promise.resolve(cloud.handle(msg)).catch((err) => toast(err.message || 'Firebase 沒有寫入'))
    return
  }
  sock.send(msg)
}

function isComplete(question) {
  return Boolean(question.text.trim() && question.options.every((option) => option.trim()))
}

function readEditor() {
  return fields.map((field) => ({
    text: field.text.value,
    options: field.opts.map((input) => input.value),
    correctIndex: Math.max(0, field.radios.findIndex((radio) => radio.checked)),
  }))
}

function prefixLen(list) {
  let count = 0
  for (const question of list) {
    if (!isComplete(question)) break
    count += 1
  }
  return count
}

function updateProgress() {
  const list = readEditor()
  const count = prefixLen(list)
  list.forEach((question, index) => {
    const label = question.text.trim() || '尚未填寫'
    fields[index].summary.textContent = [...label].slice(0, 36).join('')
    fields[index].item.classList.toggle('done', isComplete(question))
  })
  const hint = document.getElementById('quiz-progress')
  if (count === 10) hint.textContent = '10 題都完成了，可以開始。'
  else if (count === 0) hint.textContent = '第 1 題還沒完成。可以按載入範例。'
  else hint.textContent = `開始後會進行前 ${count} 題。第 ${count + 1} 題還沒完成。`
}

function fillEditor(questions) {
  questions.forEach((question, index) => {
    const field = fields[index]
    if (!field) return
    field.text.value = question.text || ''
    field.opts.forEach((input, option) => { input.value = question.options?.[option] || '' })
    const correct = Number.isInteger(question.correctIndex) ? question.correctIndex : 0
    field.radios[correct].checked = true
  })
  updateProgress()
}

function buildEditor() {
  const root = document.getElementById('editor')
  if (fields.length) return
  for (let i = 0; i < 10; i += 1) {
    const text = el('textarea', { maxlength: '300', rows: '2' })
    const opts = [0, 1, 2, 3].map(() => el('input', { maxlength: '80' }))
    const radios = [0, 1, 2, 3].map((n) => {
      const input = el('input', { type: 'radio', name: `correct-${i}`, value: String(n) })
      if (n === 0) input.checked = true
      return input
    })
    const summary = el('span', { class: 'q-sum', text: '尚未填寫' })
    const body = el('div', { class: 'q-body' }, el('label', {}, '題幹', text))
    opts.forEach((input, n) => {
      const line = el('label', { class: 'opt-line' })
      line.append(el('span', { class: 'correct-col' }, radios[n], '正解'), el('span', { text: 'ABCD'[n] }), input)
      body.append(line)
    })
    const item = el('details', { class: 'q-item', 'data-i': String(i) })
    if (i === 0) item.open = true
    item.append(el('summary', {}, el('span', { class: 'q-no', text: String(i + 1) }), summary), body)
    root.append(item)
    const mark = () => { editorTouched = true; updateProgress() }
    text.addEventListener('input', mark)
    opts.forEach((input) => input.addEventListener('input', mark))
    radios.forEach((radio) => radio.addEventListener('change', mark))
    fields.push({ item, text, opts, radios, summary })
  }
}

function sendMeta() {
  sendHost({
    type: 'host:updateMeta',
    className: document.getElementById('edit-class').value,
    teacherName: document.getElementById('edit-teacher').value,
    timeLimit: Number(document.getElementById('edit-time').value),
    showZoneCounts: document.getElementById('show-counts').checked,
  })
}

function readLlm() {
  return {
    provider: document.querySelector('input[name="llm"]:checked')?.value || 'ollama',
    ollamaUrl: document.getElementById('ollama-url').value,
    ollamaModel: document.getElementById('ollama-model').value,
    geminiModel: document.getElementById('gemini-model').value,
    geminiKey: document.getElementById('gemini-key').value,
    clearGeminiKey: document.getElementById('clear-key').checked,
  }
}

function showFlashLite(on) {
  const pick = document.getElementById('llm-pick')
  const note = document.getElementById('llm-flash')
  if (pick) pick.hidden = on
  if (note) note.hidden = !on
  const project = loadFirebaseSettings()?.projectId || 'classroom-738f3'
  const link = document.getElementById('ai-enable')
  if (link) link.href = `https://console.firebase.google.com/project/${encodeURIComponent(project)}/appcheck`
  const tokenNode = document.getElementById('appcheck-token')
  if (tokenNode) {
    const saved = localStorage.getItem('campus-quiz.appcheck')
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(saved || '')) tokenNode.textContent = saved
  }
  if (!on) return
  const radio = document.querySelector('input[name="llm"][value="google"]')
  if (radio) radio.checked = true
  const model = document.getElementById('gemini-model')
  if (model) model.value = 'gemini-2.5-flash-lite'
  syncLlmFields()
}

function syncLlmFields() {
  const provider = document.querySelector('input[name="llm"]:checked')?.value
  document.getElementById('ollama-fields').hidden = provider !== 'ollama'
  document.getElementById('gemini-fields').hidden = provider !== 'gemini'
  document.getElementById('google-fields').hidden = provider !== 'google'
}

function saveQuestions(silent) {
  sendHost({ type: 'host:setQuestions', questions: readEditor() })
  if (!silent) toast('題目已儲存')
}

function primaryStart() {
  const list = readEditor()
  const count = prefixLen(list)
  if (count < 1) {
    setConsole(true)
    document.querySelector('[data-tab="quiz"]').click()
    fields[0].item.open = true
    toast('請先完成第 1 題，或按載入範例')
    return
  }
  sendMeta()
  saveQuestions(true)
  sendHost({ type: 'host:start' })
}

function handleAction(name) {
  if (name === 'start') primaryStart()
  else if (name === 'end') sendHost({ type: 'host:end' })
  else if (name === 'summarize') sendHost({ type: 'host:summarize' })
  else if (name === 'next' || name === 'finish') sendHost({ type: 'host:next' })
  else if (name === 'reset') sendHost({ type: 'host:reset' })
}

function enterApp() {
  if (entered) return
  entered = true
  boot.hidden = true
  app.hidden = false
  document.body.classList.remove('booting', 'drawer-closed')
  if (campus) campus.destroy()
  campus = new Campus(document.getElementById('campus'), clock)
  stage = new StageView(document.getElementById('stage'), { mode: 'host', clock, onAction: handleAction })
  buildEditor()
  if (latest) apply(latest)
}

function backToBoot(force) {
  if (!force && session?.cloud) return
  entered = false
  editorTouched = false
  metaReady = false
  llmReady = false
  latest = null
  cloud?.stop()
  cloud = null
  if (session?.cloud) localStorage.removeItem('classroom-cloud')
  else localStorage.removeItem('classroom-host')
  session = null
  app.hidden = true
  boot.hidden = false
  document.body.classList.add('booting')
  document.body.classList.remove('projecting', 'drawer-closed')
  stage?.destroy()
  stage = null
  showFlashLite(webOnly)
  if (campus) campus.destroy()
  campus = new Campus(document.getElementById('boot-campus'), clock)
  paintBootResume()
}

function paintBootResume() {
  const host = loadJSON('classroom-host')
  resumeBtn.hidden = !host?.token
  if (host?.token) resumeBtn.textContent = `回到 ${host.className || host.code}`
  const cloudSaved = loadJSON('classroom-cloud')
  const cloudBtn = document.getElementById('resume-cloud')
  cloudBtn.hidden = !cloudSaved?.key
  if (cloudSaved?.key) cloudBtn.textContent = `回到 Firebase ${cloudSaved.className || cloudSaved.code}`
}

function bindCloud(host) {
  cloud = host
  host.on((msg) => {
    if (msg.type === 'welcome') {
      session = {
        cloud: true,
        code: msg.code,
        key: msg.key,
        className: msg.className,
        teacherName: msg.teacherName,
      }
      localStorage.setItem('classroom-cloud', JSON.stringify(session))
      connected = true
      paintConn()
      enterApp()
      showFlashLite(true)
      const banner = document.getElementById('cloud-error')
      if (banner && msg.persisted !== false) banner.hidden = true
      return
    }
    if (msg.type === 'state') {
      connected = true
      paintConn()
      apply(msg.state)
      return
    }
    if (msg.type === 'toast') toast(msg.message)
    if (msg.type === 'error') {
      toast(msg.message)
      const banner = document.getElementById('cloud-error')
      if (banner && msg.message) {
        banner.hidden = false
        banner.textContent = msg.message
      }
      if (msg.code === 'NO_ROOM' && !session?.cloud) backToBoot()
    }
    if (msg.type === 'appcheck' && msg.token) {
      const tokenNode = document.getElementById('appcheck-token')
      if (tokenNode) tokenNode.textContent = msg.token
    }
    if (msg.type === 'llm:test') {
      const node = document.getElementById('llm-test-result')
      node.textContent = msg.ok ? `連上了：${msg.message}` : msg.message
      node.classList.toggle('warn', !msg.ok)
    }
  })
}

async function startFirebase(resume) {
  const savedCloud = loadJSON('classroom-cloud')
  let config
  try {
    if (resume) {
      if (!savedCloud?.key) throw new Error('找不到 Firebase 課堂')
      const parsed = readJoinKey(savedCloud.key)
      if (!parsed) throw new Error('Firebase 課堂連結已失效，請重新建立')
      config = parsed.firebase
    } else {
      config = parseFirebaseConfig(document.getElementById('boot-firebase-config').value)
      saveFirebaseSettings(config)
    }
  } catch (err) {
    showBootError(err.message || 'Firebase 設定不對')
    toast(err.message || 'Firebase 設定不對')
    return
  }
  showBootError('')
  sock.stop()
  cloud?.stop()
  let host
  try {
    const { CloudHost } = await import('./cloud.js?v=13')
    host = new CloudHost(config)
    bindCloud(host)
    if (resume) await host.resume(savedCloud)
    else {
      await host.create({
        className: document.getElementById('class-name').value,
        teacherName: document.getElementById('teacher-name').value,
      })
    }
  } catch (err) {
    const message = err.message || 'Firebase 沒有連上'
    if (entered && session?.cloud) {
      const banner = document.getElementById('cloud-error')
      if (banner) {
        banner.hidden = false
        banner.textContent = message
      }
      toast(message)
      return
    }
    host?.stop()
    if (cloud === host) cloud = null
    showBootError(message)
    toast(message)
  }
}

function showBootError(message) {
  const node = document.getElementById('boot-error')
  if (!node) return
  node.hidden = !message
  node.textContent = message || ''
}

function apply(state) {
  latest = state
  clock.sync(state.serverNow)
  if (!entered) return
  buildEditor()
  if (!editorTouched && Array.isArray(state.questions)) {
    fillEditor(state.questions)
    editorTouched = true
  }
  if (!metaReady) {
    document.getElementById('edit-class').value = state.className
    document.getElementById('edit-teacher').value = state.teacherName
    const time = document.getElementById('edit-time')
    if ([...time.options].some((option) => option.value === String(state.timeLimit))) time.value = String(state.timeLimit)
    document.getElementById('show-counts').checked = state.showZoneCounts !== false
    metaReady = true
  }
  const firebaseState = document.getElementById('firebase-state')
  firebaseState.textContent = state.transport === 'firebase'
    ? `Firebase 課堂。同學用畫面上的連結加入，這一頁要開著才會出題與彙整。`
    : '同學用畫面上的連結加入。'
  document.getElementById('google-state').textContent = state.llm?.hasGoogle
    ? '這個分頁已授權 Gemini'
    : '尚未授權，彙整前請按下面的按鈕'
  if (!llmReady && state.llm?.provider) {
    const radio = document.querySelector(`input[name="llm"][value="${state.llm.provider}"]`)
    if (radio) radio.checked = true
    document.getElementById('ollama-url').value = state.llm.ollamaUrl || ''
    document.getElementById('ollama-model').value = state.llm.ollamaModel || ''
    document.getElementById('gemini-model').value = state.llm.geminiModel || ''
    llmReady = true
    syncLlmFields()
  }
  document.getElementById('key-state').textContent = state.llm?.hasGeminiKey ? '金鑰已在這台電腦的記憶體裡' : '尚未設定金鑰'
  campus.sync(state, { showQR: true })
  stage.paint(state)
  document.body.dataset.phase = state.phase
  document.getElementById('top-class').textContent = state.className
  document.getElementById('top-teacher').textContent = state.teacherName
  document.getElementById('top-code').textContent = state.code
  document.getElementById('top-count').textContent = `${state.onlineCount} 人`
  document.title = `${state.className} · 校園搶答`
  const liveIndex = state.phase === 'question' || state.phase === 'countdown' ? state.question?.index : -1
  document.querySelectorAll('.q-item').forEach((item) => {
    item.classList.toggle('is-live', Number(item.dataset.i) === liveIndex)
  })
  const hasBots = state.roster?.some((person) => person.isBot)
  const botBtn = document.getElementById('bot-btn')
  botBtn.textContent = hasBots ? '移除示範同學' : '加入 5 位示範同學'
  botBtn.disabled = state.phase === 'question' || state.phase === 'countdown' || state.phase === 'stats'
  paintPeople(state)
  lastPhase = state.phase
  if (session?.token) {
    localStorage.setItem('classroom-host', JSON.stringify({
      code: session.code,
      token: session.token,
      className: state.className,
      teacherName: state.teacherName,
    }))
  }
}

function paintPeople(state) {
  const roster = document.getElementById('roster')
  const asks = document.getElementById('ask-list')
  roster.replaceChildren()
  if (!state.roster?.length) roster.append(el('li', { class: 'hint', text: '還沒有同學。可以先加入示範同學。' }))
  else {
    for (const person of state.roster) {
      const bits = [person.nickname]
      if (person.isBot) bits.push('示範')
      if (!person.connected) bits.push('離線')
      else if (state.phase === 'question') bits.push(person.locked ? '已作答' : '作答中')
      if (person.gain != null) bits.push(person.gain > 0 ? `+${person.gain}` : '0 分')
      roster.append(el('li', { text: bits.join(' · ') }))
    }
  }
  asks.replaceChildren()
  if (!state.asks?.length) asks.append(el('li', { class: 'hint', text: '這一題還沒有人提問' }))
  else {
    for (const ask of state.asks) {
      const item = el('li')
      item.append(el('b', { text: ask.nickname }), document.createTextNode(`：${ask.text}`))
      asks.append(item)
    }
  }
}

async function toggleProject() {
  const on = !document.body.classList.contains('projecting')
  document.body.classList.toggle('projecting', on)
  if (on) {
    try { await document.documentElement.requestFullscreen() } catch { /* 瀏覽器不允許時仍隱藏控制台 */ }
  } else if (document.fullscreenElement) {
    try { await document.exitFullscreen() } catch { /* already left */ }
  }
}

document.querySelectorAll('.drawer-tabs button').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.drawer-tabs button').forEach((item) => item.classList.toggle('on', item === button))
    document.querySelectorAll('[data-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== button.dataset.tab
    })
  })
})
document.querySelectorAll('input[name="llm"]').forEach((radio) => radio.addEventListener('change', syncLlmFields))
function setConsole(open) {
  buildEditor()
  document.body.classList.toggle('console-open', open)
  for (const id of ['console-toggle', 'drawer-btn']) {
    const button = document.getElementById(id)
    if (!button) continue
    button.setAttribute('aria-expanded', open ? 'true' : 'false')
  }
}
function toggleConsole() {
  setConsole(!document.body.classList.contains('console-open'))
}
document.getElementById('console-toggle').addEventListener('click', toggleConsole)
document.getElementById('drawer-btn').addEventListener('click', toggleConsole)
document.getElementById('project-btn').addEventListener('click', toggleProject)
document.getElementById('exit-project').addEventListener('click', toggleProject)
document.getElementById('open-board').addEventListener('click', () => {
  const code = session?.code || latest?.code
  if (!code) return toast('請先建立校園')
  const target = session?.key ? pageUrl('board.html', session.key) : pageUrl(`board/${code}`)
  window.open(target, 'campus-board')
})
const sampleSelect = document.getElementById('sample-set')
for (const set of SAMPLE_SETS) {
  const option = document.createElement('option')
  option.value = set.id
  option.textContent = set.title
  sampleSelect.append(option)
}
document.getElementById('load-sample').addEventListener('click', () => {
  const set = SAMPLE_SETS.find((item) => item.id === sampleSelect.value) || SAMPLE_SETS[0]
  buildEditor()
  fillEditor(set.questions)
  editorTouched = true
  saveQuestions(true)
  toast(`已載入「${set.title}」`)
})
document.getElementById('save-meta').addEventListener('click', () => {
  sendMeta()
  toast('課堂設定已送出')
})
document.getElementById('save-llm').addEventListener('click', () => {
  sendHost({ type: 'host:setLlm', ...readLlm() })
  document.getElementById('gemini-key').value = ''
  document.getElementById('clear-key').checked = false
})
document.getElementById('test-llm').addEventListener('click', () => {
  document.getElementById('llm-test-result').textContent = '測試中…'
  sendHost({ type: 'host:testLlm', ...readLlm() })
  document.getElementById('gemini-key').value = ''
  document.getElementById('clear-key').checked = false
})
document.getElementById('bot-btn').addEventListener('click', () => {
  const hasBots = latest?.roster?.some((person) => person.isBot)
  sendHost({ type: hasBots ? 'host:removeBots' : 'host:addBots' })
})
document.getElementById('reauth-google').addEventListener('click', () => {
  if (!cloud) return toast('請先用 Firebase 建立校園')
  cloud.reauth().then(() => toast('已用 Google 授權 Gemini')).catch((err) => toast(err.message || '授權沒有完成'))
})
document.getElementById('reset-round').addEventListener('click', () => sendHost({ type: 'host:reset' }))
document.getElementById('new-room').addEventListener('click', () => {
  if (!confirm('這台電腦會離開現在的課堂。同學還在，但你會失去控制。確定嗎？')) return
  backToBoot(true)
})
document.getElementById('create-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const mode = document.querySelector('input[name="host-mode"]:checked')?.value
  if (mode === 'firebase' || webOnly) {
    startFirebase(false)
    return
  }
  cloud?.stop()
  cloud = null
  session = null
  localStorage.removeItem('classroom-host')
  sock.send({
    type: 'host:create',
    className: document.getElementById('class-name').value,
    teacherName: document.getElementById('teacher-name').value,
  })
})
resumeBtn.addEventListener('click', () => {
  const saved = loadJSON('classroom-host')
  if (!saved?.token) return
  session = saved
  enterApp()
  sock.send({ type: 'host:resume', code: saved.code, token: saved.token })
})
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) document.body.classList.remove('projecting')
})
document.addEventListener('keydown', (event) => {
  if (!entered) return
  if (event.target.closest('input, textarea, select')) return
  if (event.key === 'p' || event.key === 'P') {
    event.preventDefault()
    toggleProject()
    return
  }
  if ((event.key === 's' || event.key === 'S') && (latest?.phase === 'stats' || latest?.phase === 'finished')) {
    event.preventDefault()
    sendHost({ type: 'host:summarize' })
  }
  if ((event.key === 'n' || event.key === 'N') && latest?.phase === 'stats') {
    event.preventDefault()
    sendHost({ type: 'host:next' })
  }
  if (event.code === 'Space') {
    event.preventDefault()
    if (!latest) return
    if (latest.phase === 'lobby') primaryStart()
    else if (latest.phase === 'countdown' || latest.phase === 'question') sendHost({ type: 'host:end' })
    else if (latest.phase === 'stats') sendHost({ type: 'host:next' })
  }
})

sock.on((msg) => {
  if (cloud) return
  if (msg.type === 'open') {
    connected = true
    paintConn()
    if (session?.token && entered && !session.cloud) sock.send({ type: 'host:resume', code: session.code, token: session.token })
    return
  }
  if (msg.type === 'close') {
    connected = false
    paintConn()
    return
  }
  if (msg.type === 'welcome' && msg.role === 'host') {
    session = {
      code: msg.code,
      token: msg.token,
      className: document.getElementById('class-name').value,
      teacherName: document.getElementById('teacher-name').value,
    }
    localStorage.setItem('classroom-host', JSON.stringify(session))
    enterApp()
    return
  }
  if (msg.type === 'state') {
    apply(msg.state)
    return
  }
  if (msg.type === 'toast') toast(msg.message)
  if (msg.type === 'error') {
    toast(msg.message)
    if (msg.code === 'NO_ROOM' && !session?.cloud) backToBoot()
  }
  if (msg.type === 'llm:test') {
    const node = document.getElementById('llm-test-result')
    node.textContent = msg.ok ? `連上了：${msg.message}` : msg.message
    node.classList.toggle('warn', !msg.ok)
  }
})

function syncHostMode() {
  const firebase = document.querySelector('input[name="host-mode"]:checked')?.value === 'firebase'
  document.getElementById('boot-firebase').hidden = !firebase
  document.querySelector('#create-form button[type="submit"]').textContent = firebase ? '用 Firebase 建立' : '建立校園'
}
document.querySelectorAll('input[name="host-mode"]').forEach((radio) => {
  radio.addEventListener('change', syncHostMode)
})
const savedConfig = loadFirebaseSettings()
if (savedConfig) document.getElementById('boot-firebase-config').value = JSON.stringify(savedConfig, null, 2)
document.getElementById('resume-cloud').addEventListener('click', () => startFirebase(true))
paintBootResume()

function useWebVersion() {
  webOnly = true
  sock.stop()
  if (entered && !session?.token && !session?.cloud) backToBoot(true)
  document.querySelector('.mode-pick').hidden = true
  showFlashLite(true)
  document.querySelector('input[name="host-mode"][value="firebase"]').checked = true
  const lead = document.querySelector('.lead')
  if (lead) lead.textContent = '這是網頁版，不用安裝。貼上 Firebase 設定就能開課，同學用連結加入。'
  syncHostMode()
}
fetch(apiUrl('api/health'), { cache: 'no-store' }).then((response) => {
  if (!response.ok) useWebVersion()
}).catch(() => useWebVersion())

const saved = loadJSON('classroom-host')
if (saved?.token) {
  session = saved
  enterApp()
} else {
  campus = new Campus(document.getElementById('boot-campus'), clock)
}
