import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInAnonymously } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js'
import { getDatabase, ref, set, update, get, onChildAdded, remove, onValue, push } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js'
import { getAI, getGenerativeModel, GoogleAIBackend } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-ai.js'
import { initializeAppCheck, CustomProvider, getToken } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app-check.js'
import { makeJoinKey } from './firebase-config.js'
import { apiUrl, pageUrl } from './site.js'

const BOTS = [
  ['小雨', 'long', '#d46a9a', '#f6d3b0'],
  ['阿凱', 'cap', '#3a7ca5', '#e8b896'],
  ['米果', 'twin', '#e39b2b', '#f6d3b0'],
  ['星星', 'bow', '#6b5b95', '#c68642'],
  ['木木', 'bun', '#3d8b6e', '#8d5524'],
]
const LOOKS = new Set(['short', 'crop', 'side', 'long', 'twin', 'bun', 'cap', 'glasses', 'sport', 'bow'])
const GENDERS = new Set(['male', 'female', 'other'])
const COLORS = new Set(['#e25b45', '#e39b2b', '#3d8b6e', '#3a7ca5', '#6b5b95', '#d46a9a', '#c47b4a', '#2f6f8f'])
const SKINS = new Set(['#f6d3b0', '#e8b896', '#c68642', '#8d5524'])
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function clip(value, max) {
  const text = String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim()
  return [...text].slice(0, max).join('')
}

function cleanTitle(value, max, fallback) {
  const text = clip(value, max)
  if (!text || !/^[\p{L}\p{N}·._ -]+$/u.test(text) || !/[\p{L}\p{N}]/u.test(text)) return fallback
  return text
}

function cleanLimit(value) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 10 || number > 90) return null
  return number
}

function cleanUrl(value) {
  let text = String(value || '').trim()
  if (!/^https?:\/\/[^\s]+$/i.test(text) || text.length > 200) return 'http://127.0.0.1:11434'
  text = text.replace(/\/+$/, '').replace(/\/api(\/chat)?$/i, '')
  return text || 'http://127.0.0.1:11434'
}

function cleanModel(value, fallback) {
  const text = String(value || '').trim()
  if (!/^[\w./:-]{1,80}$/.test(text) || text.includes('..')) return fallback
  return text
}

function cleanKey(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (text.length > 200 || /\s/.test(text)) return null
  return text
}

function blankQuestion() {
  return { text: '', options: ['', '', '', ''], correctIndex: 0 }
}

function cleanQuestion(raw) {
  const source = raw || {}
  let correctIndex = Number(source.correctIndex)
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) correctIndex = 0
  return {
    text: clip(source.text, 300),
    options: [0, 1, 2, 3].map((index) => clip(source.options?.[index], 80)),
    correctIndex,
  }
}

function isComplete(question) {
  return Boolean(question?.text?.trim() && question.options?.every((option) => String(option).trim()))
}

function quizLength(room) {
  let count = 0
  for (const question of room.questions) {
    if (!isComplete(question)) break
    count += 1
  }
  return count
}

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join('')
}

function strip(value) {
  return JSON.parse(JSON.stringify(value))
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('連線逾時，請稍後再試')), ms)
    promise.then((value) => {
      clearTimeout(timer)
      resolve(value)
    }, (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

function mapFirebaseError(err) {
  const code = String(err?.code || '')
  const message = String(err?.message || '')
  if (code === 'auth/unauthorized-domain') return '這個網址還沒加入 Firebase 的授權網域。請到驗證 → 設定 → 授權網域加入它。'
  if (code === 'auth/popup-blocked') return '瀏覽器擋住了登入視窗，請允許彈出視窗後再試。'
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return '登入視窗被關掉了，請再試一次。'
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') return '請到 Firebase 啟用 Google 登入和匿名登入。'
  if (/permission[-_]denied/i.test(code) || /permission[-_]denied/i.test(message)) {
    return 'Firebase 拒絕寫入。請發布本專案的 database.rules.json，並用建立課堂的 Google 帳號。'
  }
  return message.replace(/AIza[\w-]+/g, '***') || 'Firebase 連線失敗'
}

function appFor(config, guest) {
  const name = guest ? `campus-guest-${config.projectId}` : `campus-${config.projectId}`
  const existing = getApps().find((item) => item.name === name)
  return existing || initializeApp(config, name)
}

const APP_CHECK_KEY = 'campus-quiz.appcheck'
const appChecks = new Map()
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
let consoleDebugToken = ''

function isUuid(value) {
  return UUID_RE.test(String(value || ''))
}

function rememberDebugToken(token) {
  if (!isUuid(token)) return ''
  consoleDebugToken = token
  localStorage.setItem(APP_CHECK_KEY, token)
  return token
}

const nativeConsoleLog = console.log.bind(console)
console.log = (...args) => {
  nativeConsoleLog(...args)
  const text = args.map((item) => (typeof item === 'string' ? item : '')).join(' ')
  const match = text.match(/App Check debug token:\s*"?'?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)
  if (match) rememberDebugToken(match[1])
}

function readSdkDebugToken() {
  return new Promise((resolve) => {
    const finish = (value) => resolve(isUuid(value) ? value : '')
    if (!globalThis.indexedDB?.databases) {
      finish('')
      return
    }
    globalThis.indexedDB.databases().then((list) => {
      if (!list.some((item) => item.name === 'firebase-app-check-database')) {
        finish('')
        return
      }
      const request = globalThis.indexedDB.open('firebase-app-check-database')
      request.onerror = () => finish('')
      request.onsuccess = () => {
        const db = request.result
        if (!db.objectStoreNames.contains('firebase-app-check-store')) {
          db.close()
          finish('')
          return
        }
        const get = db.transaction('firebase-app-check-store', 'readonly').objectStore('firebase-app-check-store').get('debug-token')
        get.onsuccess = () => {
          const value = get.result?.value
          db.close()
          finish(value)
        }
        get.onerror = () => {
          db.close()
          finish('')
        }
      }
    }).catch(() => finish(''))
  })
}

export function appCheckDebugToken() {
  if (isUuid(consoleDebugToken)) return consoleDebugToken
  const saved = localStorage.getItem(APP_CHECK_KEY)
  return isUuid(saved) ? saved : ''
}

async function ensureAppCheck(app) {
  const ready = appChecks.get(app.name)
  if (ready) return ready
  const fromConsole = appCheckDebugToken()
  const fromSdk = fromConsole || await readSdkDebugToken()
  const token = rememberDebugToken(fromSdk || crypto.randomUUID())
  globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = token
  const appCheck = initializeAppCheck(app, {
    provider: new CustomProvider({
      getToken: async () => ({ token: 'unused', expireTimeMillis: Date.now() + 60 * 60 * 1000 }),
    }),
    isTokenAutoRefreshEnabled: true,
  })
  appChecks.set(app.name, appCheck)
  return appCheck
}

function waitUser(auth) {
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => {
      stop()
      resolve(user || null)
    })
  })
}

function googleProvider() {
  const provider = new GoogleAuthProvider()
  provider.addScope('openid')
  provider.addScope('email')
  provider.setCustomParameters({ prompt: 'select_account' })
  return provider
}

function askIndex(room) {
  if ((room.phase === 'stats' || room.phase === 'finished') && room.live) return room.live.index
  return -1
}

function countAsks(room, index) {
  if (index < 0) return 0
  return room.players.reduce((sum, player) => sum + (player.asks[index]?.length || 0), 0)
}

function shownScore(player, room) {
  const hide = (room.phase === 'question' || room.phase === 'countdown') && room.live
  if (!hide) return player.score
  const answer = player.answers[room.live.index]
  return answer ? player.score - answer.gain : player.score
}

function tieElapsed(player, room) {
  const hidden = (room.phase === 'question' || room.phase === 'countdown') ? room.live?.index : null
  let total = 0
  for (const [key, answer] of Object.entries(player.answers)) {
    if (Number(key) === hidden) continue
    if (answer.correct) total += answer.elapsed
  }
  return total
}

function fastestId(room) {
  if (room.phase !== 'stats' || !room.live) return null
  let best = null
  for (const player of room.players) {
    const answer = player.answers[room.live.index]
    if (!answer?.correct) continue
    if (!best || answer.elapsed < best.elapsed) best = { id: player.id, elapsed: answer.elapsed }
  }
  return best?.id || null
}

function rankedRows(room) {
  const rows = room.players.map((player) => ({
    player,
    score: shownScore(player, room),
    elapsed: tieElapsed(player, room),
  }))
  rows.sort((a, b) => b.score - a.score || a.elapsed - b.elapsed || (a.player.nickname < b.player.nickname ? -1 : 1))
  let rank = 1
  rows.forEach((row, index) => {
    if (index > 0 && row.score !== rows[index - 1].score) rank = index + 1
    row.rank = rank
  })
  return rows
}

function distribution(room) {
  const counts = [0, 0, 0, 0]
  if (!room.live) return counts
  for (const player of room.players) {
    const answer = player.answers[room.live.index]
    if (answer) counts[answer.choice] += 1
  }
  return counts
}

function isPromptEcho(text) {
  return /合併後的問題|最多\s*5|統一回答|學生問題的重點|給全班的回答|約\s*120|依學生提問改寫|依題目與提問撰寫/.test(text)
}

function parseLlm(text) {
  let raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(raw.slice(start, end + 1))
      let themes = obj.themes ?? obj.questions ?? []
      if (typeof themes === 'string') themes = [themes]
      if (!Array.isArray(themes)) themes = []
      themes = themes.map((item) => clip(item, 80)).filter((item) => item && !isPromptEcho(item)).slice(0, 5)
      const answer = clip(obj.answer ?? obj.reply ?? '', 1200)
      if (answer) return { themes, answer }
    } catch {
      /* 顯示原文 */
    }
  }
  return { themes: [], answer: clip(raw, 1200) }
}

function safeError(err) {
  return clip(String(err?.message || err).replace(/AIza[\w-]+/g, '***'), 300)
}

function buildState(room, role, playerId) {
  const rows = rankedRows(room)
  const reveal = room.phase === 'stats'
  const fast = fastestId(room)
  const index = room.live?.index
  const people = rows.map((row) => {
    const answer = index == null ? null : row.player.answers[index]
    return {
      id: row.player.id,
      nickname: row.player.nickname,
      color: row.player.color,
      look: row.player.look,
      skin: row.player.skin,
      gender: row.player.gender || 'other',
      connected: row.player.isBot ? true : row.player.connected,
      isBot: Boolean(row.player.isBot),
      score: row.score,
      rank: row.rank,
      locked: room.phase === 'question' && Boolean(answer),
      choice: (room.phase === 'question' || reveal || room.phase === 'finished') && answer ? answer.choice : null,
      lastCorrect: reveal ? (answer ? answer.correct : null) : null,
      lastGain: reveal && answer ? answer.gain : null,
      fastest: fast === row.player.id,
    }
  })
  const showQuestion = room.live && room.phase !== 'lobby'
  const question = showQuestion ? {
    index: room.live.index,
    number: room.live.index + 1,
    total: quizLength(room),
    text: room.phase === 'countdown' ? '' : room.live.text,
    options: room.phase === 'countdown' ? [] : room.live.options.slice(),
    correctIndex: room.phase === 'stats' || room.phase === 'finished' ? room.live.correctIndex : null,
  } : null
  const currentAsk = askIndex(room)
  const llmCur = currentAsk >= 0 ? room.llmResults[currentAsk] : null
  const state = {
    transport: 'firebase',
    code: room.code,
    className: room.className,
    teacherName: room.teacherName,
    phase: room.phase,
    phaseAt: room.phaseAt,
    gatherAt: room.gatherAt,
    timeLimit: room.timeLimit,
    showZoneCounts: room.showZoneCounts !== false,
    quizLength: quizLength(room),
    serverNow: Date.now(),
    joinUrl: room.joinUrl,
    localUrl: room.joinUrl,
    lan: false,
    hostOnline: true,
    onlineCount: room.players.filter((player) => player.isBot || player.connected).length,
    playerCount: room.players.length,
    answeredCount: index == null ? 0 : room.players.filter((player) => player.answers[index]).length,
    askCount: countAsks(room, currentAsk),
    people,
    question,
    distribution: room.phase === 'stats' || room.phase === 'finished' ? distribution(room) : null,
    llm: {
      status: llmCur?.status || 'idle',
      error: llmCur?.error || '',
      result: llmCur?.result || null,
    },
  }
  if (role === 'host') {
    state.questions = room.questions
    state.asks = currentAsk < 0 ? [] : room.players.flatMap((player) => (
      (player.asks[currentAsk] || []).map((text) => ({ nickname: player.nickname, text }))
    ))
    state.roster = rows.map((row) => {
      const answer = index == null ? null : row.player.answers[index]
      const show = room.phase === 'stats' || room.phase === 'finished'
      return {
        id: row.player.id,
        nickname: row.player.nickname,
        connected: row.player.isBot ? true : row.player.connected,
        isBot: row.player.isBot,
        score: row.score,
        rank: row.rank,
        locked: room.phase === 'question' && Boolean(answer),
        choice: show && answer ? answer.choice : null,
        correct: show && answer ? answer.correct : null,
        gain: show && answer ? answer.gain : null,
      }
    })
    state.llm = {
      ...state.llm,
      provider: room.llm.provider,
      ollamaUrl: room.llm.ollamaUrl,
      ollamaModel: room.llm.ollamaModel,
      geminiModel: room.llm.geminiModel,
      hasGeminiKey: Boolean(room.llm.geminiKey),
      hasGoogle: Boolean(room.googleToken),
    }
  }
  if (role === 'student') {
    const row = rows.find((item) => item.player.id === playerId)
    state.me = row ? memberOf(room, row) : null
  }
  return state
}

function memberOf(room, row) {
  const index = room.live?.index
  const answer = index == null ? null : row.player.answers[index]
  const show = room.phase === 'stats' || room.phase === 'finished'
  return {
    id: row.player.id,
    nickname: row.player.nickname,
    score: row.score,
    rank: row.rank,
    answered: Boolean(answer) && (room.phase === 'question' || show),
    choice: answer && (room.phase === 'question' || show) ? answer.choice : null,
    lastCorrect: room.phase === 'stats' ? (answer ? answer.correct : null) : null,
    lastGain: room.phase === 'stats' && answer ? answer.gain : null,
    askCount: askIndex(room) >= 0 ? (row.player.asks[askIndex(room)]?.length || 0) : 0,
  }
}

function freshRoom(code, className, teacherName, joinUrl) {
  return {
    code,
    className,
    teacherName,
    joinUrl,
    timeLimit: 20,
    showZoneCounts: true,
    questions: Array.from({ length: 10 }, blankQuestion),
    players: [],
    phase: 'lobby',
    phaseAt: Date.now(),
    gatherAt: 0,
    live: null,
    llm: {
      provider: 'ollama',
      ollamaUrl: 'http://127.0.0.1:11434',
      ollamaModel: 'qwen2.5',
      geminiModel: 'gemini-2.5-flash-lite',
      geminiKey: '',
    },
    llmResults: {},
    llmBusy: false,
    googleToken: '',
    timer: null,
    botTimers: [],
  }
}

export class CloudHost {
  constructor(config) {
    this.config = config
    this.handlers = new Set()
    this.room = null
    this.db = null
    this.uid = ''
    this.base = ''
    this.tail = Promise.resolve()
    this.memberIds = new Set()
    this.inboxOff = null
    this.stopped = false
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
    this.inboxOff?.()
    this.inboxOff = null
    this.playersOff?.()
    this.playersOff = null
    if (this.room) {
      clearTimeout(this.room.timer)
      for (const timer of this.room.botTimers) clearTimeout(timer)
    }
  }

  async create({ className, teacherName }) {
    await this.signIn(true)
    const db = this.db
    const code = newCode()
    const key = makeJoinKey(this.config, code)
    const room = freshRoom(code, cleanTitle(className, 12, '榕光校園'), cleanTitle(teacherName, 10, '老師'), pageUrl('join.html', key))
    this.addBots(room)
    room.googleToken = this.googleToken || ''
    this.room = room
    this.base = `campusQuiz/rooms/${code}`
    this.emit({
      type: 'welcome',
      role: 'host',
      code,
      key,
      className: room.className,
      teacherName: room.teacherName,
      projectId: this.config.projectId,
      persisted: false,
    })
    let persisted = false
    let writeError = ''
    try {
      await set(ref(db, `${this.base}/ownerUid`), this.uid)
      await update(ref(db, this.base), { createdAt: Date.now() })
      persisted = true
    } catch (err) {
      writeError = mapFirebaseError(err)
    }
    this.listen()
    if (persisted) {
      this.emit({
        type: 'welcome',
        role: 'host',
        code,
        key,
        className: room.className,
        teacherName: room.teacherName,
        projectId: this.config.projectId,
        persisted: true,
      })
    }
    this.publish()
    if (writeError) this.emit({ type: 'error', message: writeError })
  }

  async resume(saved) {
    await this.signIn(false)
    const code = String(saved?.code || '')
    const key = saved?.key || makeJoinKey(this.config, code)
    this.base = `campusQuiz/rooms/${code}`
    const room = freshRoom(code, cleanTitle(saved?.className, 12, '榕光校園'), cleanTitle(saved?.teacherName, 10, '老師'), pageUrl('join.html', key))
    room.googleToken = this.googleToken || ''
    this.room = room
    const welcome = (persisted) => this.emit({
      type: 'welcome',
      role: 'host',
      code,
      key,
      className: room.className,
      teacherName: room.teacherName,
      projectId: this.config.projectId,
      persisted,
    })
    welcome(false)
    let data = null
    try {
      data = (await get(ref(this.db, this.base))).val()
    } catch (err) {
      this.listen()
      this.publish()
      this.emit({ type: 'error', message: mapFirebaseError(err) })
      return
    }
    if (data?.ownerUid && data.ownerUid !== this.uid) {
      this.addBots(room)
      this.listen()
      this.publish()
      this.emit({ type: 'error', message: '這間 Firebase 課堂不是這個 Google 帳號建立的。題庫控制台先留在這個畫面，可以重新建立或換帳號。' })
      return
    }
    if (data?.host) {
      room.className = cleanTitle(data.host.className, 12, room.className)
      room.teacherName = cleanTitle(data.host.teacherName, 10, room.teacherName)
      room.timeLimit = cleanLimit(data.host.timeLimit) || 20
      room.showZoneCounts = data.host.showZoneCounts !== false
      room.questions = Array.isArray(data.host.questions) ? data.host.questions.map(cleanQuestion) : room.questions
      room.phase = data.host.phase || 'lobby'
      room.phaseAt = Number(data.host.phaseAt) || Date.now()
      room.gatherAt = Number(data.host.gatherAt) || 0
      room.live = data.host.live || null
      room.llmResults = data.host.llmResults || {}
      room.players = Array.isArray(data.host.players) ? data.host.players.map((player) => ({
        ...player,
        connected: player.isBot ? true : player.connected !== false,
        answers: player.answers || {},
        asks: player.asks || {},
        score: Number(player.score) || 0,
      })) : []
    } else this.addBots(room)
    room.llm.provider = 'google'
    room.llm.geminiModel = 'gemini-2.5-flash-lite'
    this.listen()
    welcome(true)
    this.restoreClock()
    this.publish()
  }

  async reauth() {
    await this.signIn(true)
    this.publish()
  }

  listen() {
    this.inboxOff?.()
    const inbox = ref(this.db, `${this.base}/inbox`)
    this.inboxOff = onChildAdded(inbox, (snap) => {
      const item = snap.val()
      remove(snap.ref).catch(() => {})
      if (item) this.takeInbox(item)
    }, (err) => {
      this.emit({ type: 'error', message: mapFirebaseError(err) })
    })
    this.playersOff?.()
    this.playersOff = onValue(ref(this.db, `${this.base}/players`), (snap) => {
      this.syncPlayers(snap.val() || {})
    }, (err) => {
      this.emit({ type: 'error', message: mapFirebaseError(err) })
    })
  }

  restoreClock() {
    const room = this.room
    if (room.phase === 'countdown') {
      const left = room.phaseAt + 3000 - Date.now()
      room.timer = setTimeout(() => this.beginQuestion(), Math.max(0, left))
    } else if (room.phase === 'question' && room.live) {
      const left = room.phaseAt + room.timeLimit * 1000 - Date.now()
      if (left <= 0) this.endQuestion()
      else {
        room.timer = setTimeout(() => this.endQuestion(), left)
        this.scheduleBots()
      }
    }
  }

  async signIn(popup) {
    const app = appFor(this.config)
    const auth = getAuth(app)
    this.db = getDatabase(app)
    try {
      if (!popup) await waitUser(auth)
      if (popup || !auth.currentUser) {
        const cred = await signInWithPopup(auth, googleProvider())
        const token = GoogleAuthProvider.credentialFromResult(cred)?.accessToken || ''
        if (token) this.googleToken = token
      }
      if (!auth.currentUser) throw new Error('Google 登入沒有完成')
      this.uid = auth.currentUser.uid
      if (this.room) this.room.googleToken = this.googleToken || ''
    } catch (err) {
      throw new Error(mapFirebaseError(err))
    }
  }

  addBots(room = this.room) {
    for (const [nickname, look, color, skin] of BOTS) {
      if (room.players.some((player) => player.nickname === nickname)) continue
      if (room.players.length >= 60) break
      room.players.push({
        id: `bot-${nickname}`,
        nickname,
        look,
        color,
        skin,
        isBot: true,
        connected: true,
        score: 0,
        answers: {},
        asks: {},
      })
    }
  }

  publish() {
    if (!this.room || this.stopped) return
    const room = this.room
    const hostState = buildState(room, 'host', null)
    const board = buildState(room, 'board', null)
    const payload = {
      public: strip(board),
      host: strip({
        className: room.className,
        teacherName: room.teacherName,
        timeLimit: room.timeLimit,
        showZoneCounts: room.showZoneCounts !== false,
        phase: room.phase,
        phaseAt: room.phaseAt,
        gatherAt: room.gatherAt,
        questions: room.questions,
        live: room.live,
        llm: {
          provider: room.llm.provider,
          ollamaUrl: room.llm.ollamaUrl,
          ollamaModel: room.llm.ollamaModel,
          geminiModel: room.llm.geminiModel,
          hasGeminiKey: Boolean(room.llm.geminiKey),
        },
        llmResults: room.llmResults,
        players: room.players,
      }),
    }
    const nextIds = new Set()
    for (const player of room.players) {
      if (player.isBot) continue
      nextIds.add(player.id)
      const row = rankedRows(room).find((item) => item.player.id === player.id)
      payload[`members/${player.id}`] = row ? strip(memberOf(room, row)) : null
    }
    for (const id of this.memberIds) {
      if (!nextIds.has(id)) payload[`members/${id}`] = null
    }
    this.memberIds = nextIds
    this.emit({ type: 'state', state: hostState })
    this.tail = this.tail.then(async () => {
      try {
        await update(ref(this.db, this.base), payload)
      } catch (err) {
        this.emit({ type: 'error', message: mapFirebaseError(err) })
      }
    })
  }

  notice(uid, message) {
    if (!uid) return
    update(ref(this.db, this.base), { [`notices/${uid}`]: clip(message, 80) }).catch(() => {})
  }

  takeInbox(item) {
    const room = this.room
    if (!room || this.stopped) return
    const uid = String(item.uid || '')
    if (item.type === 'join') return this.joinPlayer(uid, item)
    const player = room.players.find((itemPlayer) => itemPlayer.id === uid)
    if (!player) return
    if (item.type === 'leave') {
      room.players = room.players.filter((itemPlayer) => itemPlayer.id !== uid)
      this.publish()
      return
    }
    if (item.type === 'answer') {
      this.record(player, Number(item.choice))
      return
    }
    if (item.type === 'ask') {
      const index = askIndex(room)
      if (index < 0) return this.notice(uid, '等成績公布後再提問')
      const text = clip(item.text, 120)
      if (!text) return
      const list = player.asks[index] || (player.asks[index] = [])
      if (list.length >= 2) return this.notice(uid, '這一題最多提兩個問題')
      list.push(text)
      this.publish()
    }
  }

  joinPlayer(uid, item) {
    const room = this.room
    if (!uid) return
    const nickname = cleanTitle(item.nickname, 10, '')
    if (!nickname) return this.notice(uid, '暱稱只能用文字或數字')
    const existing = room.players.find((player) => player.id === uid)
    if (existing) {
      existing.connected = true
      existing.nickname = nickname
      this.publish()
      return
    }
    if (room.players.some((player) => player.nickname === nickname)) return this.notice(uid, '已經有人用這個暱稱')
    if (room.players.length >= 60) return this.notice(uid, '這間校園已經滿了')
    room.players.push({
      id: uid,
      nickname,
      look: LOOKS.has(item.look) ? item.look : 'short',
      color: COLORS.has(item.color) ? item.color : '#e25b45',
      skin: SKINS.has(item.skin) ? item.skin : '#f6d3b0',
      gender: GENDERS.has(item.gender) ? item.gender : 'other',
      isBot: false,
      connected: true,
      score: 0,
      answers: {},
      asks: {},
    })
    update(ref(this.db, this.base), { [`notices/${uid}`]: null }).catch(() => {})
    this.publish()
  }

  syncPlayers(raw) {
    this.remotePlayers = raw && typeof raw === 'object' ? raw : {}
    const room = this.room
    if (!room || this.stopped) return
    let changed = false
    for (const [uid, item] of Object.entries(this.remotePlayers)) {
      if (!item || typeof item !== 'object') continue
      const player = this.ensureRemotePlayer(uid, item)
      if (!player) continue
      if (item.left) {
        if (player.connected) {
          player.connected = false
          changed = true
        }
        continue
      }
      if (!player.connected) {
        player.connected = true
        changed = true
      }
      if (this.applyStoredAsks(player, item)) changed = true
      const stored = room.live ? item.answers?.[room.live.index] : null
      if (stored && !player.answers[room.live.index]) {
        if (this.record(player, Number(stored.choice), stored.at)) changed = false
      }
    }
    if (changed) this.publish()
  }

  ensureRemotePlayer(uid, item) {
    const room = this.room
    const existing = room.players.find((player) => player.id === uid)
    if (existing) return existing
    if (item.left) return null
    const nickname = cleanTitle(item.nickname, 10, '')
    if (!nickname) return null
    this.told = this.told || new Set()
    if (room.players.some((player) => player.nickname === nickname)) {
      if (!this.told.has(`${uid}:nick`)) {
        this.told.add(`${uid}:nick`)
        this.notice(uid, '已經有人用這個暱稱')
      }
      return null
    }
    if (room.players.length >= 60) {
      if (!this.told.has(`${uid}:full`)) {
        this.told.add(`${uid}:full`)
        this.notice(uid, '這間校園已經滿了')
      }
      return null
    }
    const player = {
      id: uid,
      nickname,
      look: LOOKS.has(item.look) ? item.look : 'short',
      color: COLORS.has(item.color) ? item.color : '#e25b45',
      skin: SKINS.has(item.skin) ? item.skin : '#f6d3b0',
      gender: GENDERS.has(item.gender) ? item.gender : 'other',
      isBot: false,
      connected: true,
      score: 0,
      answers: {},
      asks: {},
    }
    room.players.push(player)
    update(ref(this.db, this.base), { [`notices/${uid}`]: null }).catch(() => {})
    return player
  }

  applyStoredAsks(player, item) {
    const index = askIndex(this.room)
    if (index < 0 || !item.asks?.[index]) return false
    const incoming = Object.values(item.asks[index])
      .map((entry) => clip(entry?.text || '', 120))
      .filter(Boolean)
      .slice(0, 2)
    const current = player.asks[index] || []
    if (incoming.length === current.length && incoming.every((text, number) => text === current[number])) return false
    player.asks[index] = incoming
    return true
  }

  scoreStoredAnswers() {
    const room = this.room
    if (!room?.live) return
    for (const [uid, item] of Object.entries(this.remotePlayers || {})) {
      const player = room.players.find((itemPlayer) => itemPlayer.id === uid)
      const stored = item?.answers?.[room.live.index]
      if (!player || !stored || player.answers[room.live.index]) continue
      this.record(player, Number(stored.choice), stored.at)
    }
  }

  clearTimers() {
    const room = this.room
    clearTimeout(room.timer)
    room.timer = null
    for (const timer of room.botTimers) clearTimeout(timer)
    room.botTimers = []
  }

  beginCountdown(index) {
    const room = this.room
    this.clearTimers()
    const question = room.questions[index]
    room.live = {
      index,
      text: question.text,
      options: question.options.slice(),
      correctIndex: question.correctIndex,
    }
    room.phase = 'countdown'
    room.phaseAt = Date.now()
    room.gatherAt = room.phaseAt
    room.timer = setTimeout(() => this.beginQuestion(), 3000)
    this.publish()
  }

  beginQuestion() {
    const room = this.room
    if (!room || room.phase !== 'countdown' || !room.live) return
    this.clearTimers()
    room.phase = 'question'
    room.phaseAt = Date.now()
    room.live.startedAt = room.phaseAt
    room.timer = setTimeout(() => this.endQuestion(), room.timeLimit * 1000)
    this.scheduleBots()
    this.scoreStoredAnswers()
    this.publish()
  }

  endQuestion() {
    const room = this.room
    if (!room || room.phase !== 'question') return
    this.clearTimers()
    room.phase = 'stats'
    room.phaseAt = Date.now()
    this.publish()
  }

  allLocked() {
    const room = this.room
    const active = room.players.filter((player) => player.isBot || player.connected)
    if (!active.length || !room.live) return false
    return active.every((player) => player.answers[room.live.index])
  }

  record(player, choice, at) {
    const room = this.room
    if (!room.live || (room.phase !== 'question' && room.phase !== 'stats')) return false
    const index = room.live.index
    if (player.answers[index]) return false
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return false
    const start = room.live.startedAt || room.phaseAt
    const elapsed = Math.max(0, (Number(at) || Date.now()) - start)
    if (elapsed > room.timeLimit * 1000 + 1500) return false
    const correct = choice === room.live.correctIndex
    const ratio = Math.min(1, Math.max(0, elapsed / (room.timeLimit * 1000)))
    const gain = correct ? Math.round(1000 - 500 * ratio) : 0
    player.answers[index] = { choice, elapsed, correct, gain }
    player.score += gain
    if (room.phase === 'question' && this.allLocked()) this.endQuestion()
    else this.publish()
    return true
  }

  scheduleBots() {
    const room = this.room
    const limit = room.timeLimit * 1000
    for (const player of room.players) {
      if (!player.isBot || player.answers[room.live.index]) continue
      const delay = 500 + Math.random() * Math.max(600, limit * 0.82)
      const timer = setTimeout(() => {
        if (room.phase !== 'question' || !room.live) return
        this.record(player, Math.floor(Math.random() * 4))
      }, delay)
      room.botTimers.push(timer)
    }
  }

  resetRound() {
    const room = this.room
    this.clearTimers()
    for (const player of room.players) {
      player.score = 0
      player.answers = {}
      player.asks = {}
    }
    room.llmResults = {}
    room.phase = 'lobby'
    room.phaseAt = Date.now()
    room.gatherAt = 0
    room.live = null
    this.publish()
  }

  applyLlm(msg) {
    const room = this.room
    if (msg.provider === 'ollama' || msg.provider === 'gemini' || msg.provider === 'google') room.llm.provider = msg.provider
    if (msg.ollamaUrl != null) room.llm.ollamaUrl = cleanUrl(msg.ollamaUrl)
    if (msg.ollamaModel != null) room.llm.ollamaModel = cleanModel(msg.ollamaModel, room.llm.ollamaModel)
    if (msg.geminiModel != null) room.llm.geminiModel = cleanModel(msg.geminiModel, room.llm.geminiModel)
    if (msg.clearGeminiKey) room.llm.geminiKey = ''
    else if (typeof msg.geminiKey === 'string' && msg.geminiKey.trim()) {
      const key = cleanKey(msg.geminiKey)
      if (key == null) return 'API 金鑰格式不對'
      room.llm.geminiKey = key
    }
    return ''
  }

  async callModel(prompt, timeoutMs, system) {
    const room = this.room
    if (room.llm.provider === 'gemini' || room.llm.provider === 'google') {
      room.llm.provider = 'gemini'
      if (!room.llm.geminiKey) throw new Error('請先貼上 Gemini API 金鑰，再按儲存')
      return this.callGemini(prompt, timeoutMs, system, false)
    }
    room.llm.provider = 'ollama'
    return this.callOllama(prompt, timeoutMs, system)
  }

  async prepareAppCheck() {
    try {
      await ensureAppCheck(appFor(this.config))
      const token = appCheckDebugToken()
      if (token) this.emit({ type: 'appcheck', token })
    } catch {
      /* 課堂仍可使用，測試連線時會再顯示權杖 */
    }
  }

  appCheckMessage(err) {
    const detail = clip(String(err?.message || err).replace(/AIza[\w-]+/g, '***'), 100)
    return detail || 'Gemini 還沒連上'
  }

  async callGeminiRest(prompt, timeoutMs, system, apiKey) {
    const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const body = {
      contents: [{ role: 'user', parts: [{ text: system ? `${system}\n\n${prompt}` : prompt }] }],
      generationConfig: { temperature: 0.4 },
    }
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        const detail = String(data.error?.message || `Gemini 錯誤 ${response.status}`).replace(/AIza[\w-]+/g, '***')
        throw new Error(detail)
      }
      const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('') || ''
      if (!text.trim()) throw new Error('Gemini 沒有回覆')
      return text
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('連線逾時，請稍後再試')
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  async callFlashLite(prompt, timeoutMs, system) {
    const app = appFor(this.config)
    const appCheck = await ensureAppCheck(app)
    try {
      const minted = await getToken(appCheck, false)
      if (!minted?.token || minted.token.length < 20) throw new Error('App Check 沒有核發權杖')
      const ai = getAI(app, { backend: new GoogleAIBackend() })
      const model = getGenerativeModel(ai, {
        model: 'gemini-2.5-flash-lite',
        generationConfig: { temperature: 0.4 },
      })
      const full = system ? `${system}\n\n${prompt}` : prompt
      const result = await withTimeout(model.generateContent(full), timeoutMs)
      const text = result.response.text()
      if (!String(text || '').trim()) throw new Error('Gemini 沒有回覆')
      return text
    } catch (err) {
      if (err?.message === '連線逾時，請稍後再試') throw err
      const text = String(err?.message || err)
      if (/403|permission|denied|app ?check|blocked|權杖|exchange|debug/i.test(text)) throw new Error(this.appCheckMessage(err))
      throw err
    }
  }

  ollamaTargets() {
    const targets = []
    const host = location.hostname
    if (host === 'localhost' || host === '127.0.0.1') targets.push(apiUrl('api/ollama/chat'))
    else targets.push('http://127.0.0.1:4173/api/ollama/chat')
    return targets
  }

  async postOllamaProxy(target, messages, timeoutMs) {
    const room = this.room
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: room.llm.ollamaUrl, model: room.llm.ollamaModel, messages }),
        signal: controller.signal,
      })
      if (response.status === 404) return ''
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || '連不到這台電腦的 Ollama')
      if (!String(data.text || '').trim()) throw new Error('Ollama 沒有回覆')
      return data.text
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('連線逾時，請稍後再試')
      if (err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message || err))) return ''
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  async callOllama(prompt, timeoutMs, system) {
    const messages = []
    if (system) messages.push({ role: 'system', content: system })
    messages.push({ role: 'user', content: prompt })
    for (const target of this.ollamaTargets()) {
      const text = await this.postOllamaProxy(target, messages, timeoutMs)
      if (text) return text
    }
    return this.callOllamaDirect(messages, timeoutMs)
  }

  async callOllamaDirect(messages, timeoutMs) {
    const room = this.room
    const url = cleanUrl(room.llm.ollamaUrl)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(`${url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: room.llm.ollamaModel,
          messages,
          stream: false,
          options: { temperature: 0.4 },
        }),
        signal: controller.signal,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || `Ollama 錯誤 ${response.status}`)
      const text = data.message?.content || ''
      if (!String(text).trim()) throw new Error('Ollama 沒有回覆')
      return text
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('連線逾時，請稍後再試')
      if (/Failed to fetch|NetworkError|Load failed/i.test(String(err?.message || err))) {
        throw new Error('連不到這台電腦的 Ollama。請先啟動它；若瀏覽器擋住，請讓 Ollama 允許這個網站。')
      }
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  async callGemini(prompt, timeoutMs, system, useGoogle) {
    const room = this.room
    const headers = { 'Content-Type': 'application/json' }
    if (useGoogle) {
      if (!room.googleToken) throw new Error('請先按「用 Google 授權 Gemini」。權杖只留在這個分頁，重新整理後要再授權。')
      headers.Authorization = `Bearer ${room.googleToken}`
      headers['x-goog-user-project'] = this.config.projectId
    } else if (room.llm.geminiKey) {
      headers['x-goog-api-key'] = room.llm.geminiKey
    } else {
      throw new Error('請先貼上 Gemini API 金鑰')
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const model = encodeURIComponent(room.llm.geminiModel)
    try {
      const body = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4 },
      }
      if (system) body.systemInstruction = { parts: [{ text: system }] }
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        const detail = String(data.error?.message || `Gemini 錯誤 ${response.status}`).replace(/AIza[\w-]+/g, '***')
        throw new Error(clip(detail, 180))
      }
      const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('') || ''
      if (!text.trim()) throw new Error('Gemini 沒有回覆')
      return text
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('連線逾時，請稍後再試')
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  summarizePrompt(index) {
    const room = this.room
    const question = room.questions[index]
    const asks = []
    for (const player of room.players) {
      for (const text of player.asks[index] || []) asks.push(text)
    }
    const letter = 'ABCD'[question.correctIndex]
    return `你是國中小課堂的助教。請用繁體中文，語氣清楚、友善、適合學生。
不要點名，不要延伸不適當的內容。若問題偏離題目，請溫和地拉回學習重點。
不確定就直說不確定，不要編造。

題目：${question.text}
選項：
A. ${question.options[0]}
B. ${question.options[1]}
C. ${question.options[2]}
D. ${question.options[3]}
正確答案：${letter}. ${question.options[question.correctIndex]}

學生提問（已匿名）：
${asks.map((text, number) => `${number + 1}. ${text}`).join('\n')}

請只輸出一個 JSON 物件，不要加 markdown，不要重述這些指示。
themes 是陣列，每項一句話，改寫學生真正想問的重點，最多 5 項。
answer 是給全班看的回答，大約 120 到 220 字。
{"themes":["依學生提問改寫"],"answer":"依題目與提問撰寫"}`
  }

  async summarize() {
    const room = this.room
    const index = askIndex(room)
    if (index < 0) return this.emit({ type: 'error', message: '等這一題公布成績後再彙整' })
    if (!countAsks(room, index)) return this.emit({ type: 'error', message: '這一題還沒有人提問' })
    if (room.llmBusy) return this.emit({ type: 'error', message: 'AI 還在想，請稍候' })
    room.llmBusy = true
    room.llmResults[index] = { status: 'loading', error: '', result: null }
    this.publish()
    try {
      const text = await this.callModel(this.summarizePrompt(index), 60000, '你是課堂助教，使用繁體中文。只輸出使用者要求的 JSON。')
      room.llmResults[index] = { status: 'ready', error: '', result: parseLlm(text) }
    } catch (err) {
      room.llmResults[index] = { status: 'error', error: safeError(err), result: null }
    } finally {
      room.llmBusy = false
      this.publish()
    }
  }

  async testLlm(msg) {
    const problem = this.applyLlm(msg)
    this.publish()
    if (problem) return this.emit({ type: 'llm:test', ok: false, message: problem })
    if (this.room.llmBusy) return this.emit({ type: 'llm:test', ok: false, message: 'AI 還在忙，請稍候再測試' })
    this.room.llmBusy = true
    try {
      const text = await this.callModel('請只用繁體中文回覆這四個字：連線成功', 20000, '')
      this.emit({ type: 'llm:test', ok: true, message: clip(text, 80) })
    } catch (err) {
      this.emit({ type: 'llm:test', ok: false, message: safeError(err) })
    } finally {
      this.room.llmBusy = false
    }
  }

  handle(msg) {
    const room = this.room
    if (!room) return
    const type = msg?.type
    if (type === 'host:updateMeta') {
      room.className = cleanTitle(msg.className, 12, room.className)
      room.teacherName = cleanTitle(msg.teacherName, 10, room.teacherName)
      const limit = cleanLimit(msg.timeLimit)
      if (limit && room.phase !== 'question' && room.phase !== 'countdown') room.timeLimit = limit
      if (typeof msg.showZoneCounts === 'boolean') room.showZoneCounts = msg.showZoneCounts
      this.publish()
      return
    }
    if (type === 'host:setQuestions') {
      if (!Array.isArray(msg.questions) || msg.questions.length !== 10) {
        return this.emit({ type: 'error', message: '題目需要剛好 10 題' })
      }
      room.questions = msg.questions.map(cleanQuestion)
      this.publish()
      return
    }
    if (type === 'host:setLlm') {
      const problem = this.applyLlm(msg)
      this.publish()
      if (problem) this.emit({ type: 'error', message: problem })
      else this.emit({ type: 'toast', message: 'AI 設定已儲存' })
      return
    }
    if (type === 'host:testLlm') return this.testLlm(msg)
    if (type === 'host:start') {
      if (room.phase !== 'lobby') return this.emit({ type: 'error', message: '這一輪還在進行' })
      if (quizLength(room) < 1) return this.emit({ type: 'error', message: '請先完成第 1 題' })
      this.beginCountdown(0)
      return
    }
    if (type === 'host:end') {
      if (room.phase === 'countdown') return this.beginQuestion()
      if (room.phase === 'question') return this.endQuestion()
      return
    }
    if (type === 'host:next') {
      if (room.phase !== 'stats' || !room.live) return this.emit({ type: 'error', message: '現在不能換題' })
      const upcoming = room.live.index + 1
      if (upcoming >= quizLength(room)) {
        room.phase = 'finished'
        room.phaseAt = Date.now()
        this.publish()
        return
      }
      this.beginCountdown(upcoming)
      return
    }
    if (type === 'host:reset') return this.resetRound()
    if (type === 'host:summarize') return this.summarize()
    if (type === 'host:addBots') {
      if (room.phase !== 'lobby') return this.emit({ type: 'error', message: '請在開題前加入示範同學' })
      this.addBots()
      this.publish()
      return
    }
    if (type === 'host:removeBots') {
      if (room.phase !== 'lobby' && room.phase !== 'finished') {
        return this.emit({ type: 'error', message: '開題前或總排名時才能移除示範同學' })
      }
      room.players = room.players.filter((player) => !player.isBot)
      this.publish()
    }
  }
}

export class CloudStudent {
  constructor(key) {
    this.key = key
    this.handlers = new Set()
    this.publicState = null
    this.me = null
    this.db = null
    this.uid = ''
    this.offs = []
  }

  on(fn) {
    this.handlers.add(fn)
    return () => this.handlers.delete(fn)
  }

  emit(msg) {
    for (const fn of this.handlers) fn(msg)
  }

  stop() {
    clearTimeout(this.waitTimer)
    for (const off of this.offs) off()
    this.offs = []
  }

  async start() {
    try {
      const app = appFor(this.key.firebase, true)
      const auth = getAuth(app)
      this.db = getDatabase(app)
      await signInAnonymously(auth)
      this.uid = auth.currentUser.uid
    } catch (err) {
      throw new Error(mapFirebaseError(err))
    }
    const base = `campusQuiz/rooms/${this.key.code}`
    this.offs.push(onValue(ref(this.db, `${base}/public`), (snap) => {
      this.publicState = snap.val()
      if (this.publicState) clearTimeout(this.waitTimer)
      this.emitState()
    }, (err) => {
      this.emit({ type: 'error', message: mapFirebaseError(err) })
    }))
    this.waitTimer = setTimeout(() => {
      if (!this.publicState) this.emit({ type: 'error', message: '還沒連上這間校園。請確認老師的頁面還開著，而且已發布資料庫規則。' })
    }, 8000)
    this.offs.push(onValue(ref(this.db, `${base}/members/${this.uid}`), (snap) => {
      this.me = snap.val()
      this.emitState()
    }))
    this.offs.push(onValue(ref(this.db, `${base}/notices/${this.uid}`), (snap) => {
      const text = snap.val()
      if (text) this.emit({ type: 'error', message: text, code: 'NAME' })
    }))
  }

  emitState() {
    if (!this.publicState) return
    this.emit({ type: 'state', state: { ...this.publicState, me: this.me || null } })
  }

  async writeOwn(path, value, inbox) {
    try {
      await set(ref(this.db, path), value)
    } catch (err) {
      await push(ref(this.db, `campusQuiz/rooms/${this.key.code}/inbox`), { uid: this.uid, ...inbox })
    }
  }

  async send(msg) {
    if (!this.uid || !this.db) return
    const base = `campusQuiz/rooms/${this.key.code}/players/${this.uid}`
    try {
      if (msg.type === 'student:join') {
        const nickname = clip(msg.nickname, 10)
        if (!nickname) throw new Error('請先填暱稱')
        const profile = {
          nickname,
          look: msg.look || 'short',
          color: msg.color || '#e25b45',
          skin: msg.skin || '#f6d3b0',
          gender: msg.gender || 'other',
          joinedAt: Date.now(),
        }
        await this.writeOwn(base, profile, { type: 'join', ...profile })
        return
      }
      if (msg.type === 'student:answer') {
        const index = this.publicState?.question?.index
        if (this.publicState?.phase !== 'question' || !Number.isInteger(index)) throw new Error('現在不能作答')
        const choice = Number(msg.choice)
        if (!Number.isInteger(choice) || choice < 0 || choice > 3) return
        await this.writeOwn(`${base}/answers/${index}`, { choice, at: Date.now() }, { type: 'answer', choice })
        return
      }
      if (msg.type === 'student:ask') {
        const index = this.publicState?.question?.index
        const phase = this.publicState?.phase
        if ((phase !== 'stats' && phase !== 'finished') || !Number.isInteger(index)) throw new Error('等成績公布後再提問')
        const text = clip(msg.text, 120)
        if (!text) return
        try {
          await push(ref(this.db, `${base}/asks/${index}`), { text, at: Date.now() })
        } catch (err) {
          await push(ref(this.db, `campusQuiz/rooms/${this.key.code}/inbox`), { uid: this.uid, type: 'ask', text })
        }
        return
      }
      if (msg.type === 'student:leave') {
        try {
          await update(ref(this.db, base), { left: true })
        } catch (err) {
          await push(ref(this.db, `campusQuiz/rooms/${this.key.code}/inbox`), { uid: this.uid, type: 'leave' })
        }
      }
    } catch (err) {
      this.emit({ type: 'error', message: err?.code ? mapFirebaseError(err) : (err.message || '作答沒有寫進 Firebase') })
    }
  }
}

export class CloudWatch {
  constructor(key) {
    this.key = key
    this.handlers = new Set()
    this.off = null
  }

  on(fn) {
    this.handlers.add(fn)
    return () => this.handlers.delete(fn)
  }

  async start() {
    try {
      const app = appFor(this.key.firebase, true)
      const auth = getAuth(app)
      const db = getDatabase(app)
      if (!auth.currentUser) await signInAnonymously(auth)
      let seen = false
      this.off = onValue(ref(db, `campusQuiz/rooms/${this.key.code}/public`), (snap) => {
        const state = snap.val()
        if (!state) return
        seen = true
        for (const fn of this.handlers) fn({ type: 'state', state })
      }, (err) => {
        for (const fn of this.handlers) fn({ type: 'error', message: mapFirebaseError(err) })
      })
      setTimeout(() => {
        if (!seen) {
          for (const fn of this.handlers) fn({ type: 'error', message: '這間校園還沒打開', code: 'NO_ROOM' })
        }
      }, 8000)
    } catch (err) {
      throw new Error(mapFirebaseError(err))
    }
  }
}
