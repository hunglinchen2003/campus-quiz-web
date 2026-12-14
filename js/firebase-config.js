const STORAGE_KEY = 'campus-quiz.firebase.v1'
const KEY_PREFIX = 'CQ1.'

function matchingBrace(text, start) {
  let depth = 0
  let quote = ''
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') {
        i += 1
        continue
      }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function looseObject(text) {
  let raw = String(text || '').trim()
  if (!raw) throw new Error('請貼上 Firebase 的網頁設定')
  raw = raw.replace(/<script\b[^>]*>/gi, '').replace(/<\/script>/gi, '')
  raw = raw.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/｛/g, '{').replace(/｝/g, '}')
  raw = raw.replace(/\/\*[\s\S]*?\*\//g, '')
  raw = raw.replace(/(^|\n)\s*\/\/.*$/gm, '$1')
  const marked = raw.search(/firebaseConfig\s*=\s*\{/)
  const start = marked >= 0 ? raw.indexOf('{', marked) : raw.indexOf('{')
  if (start < 0) throw new Error('找不到 firebaseConfig。請貼上大括號那一段，整段 script 也可以。')
  const end = matchingBrace(raw, start)
  if (end < 0) throw new Error('大括號沒有成對，請從 Firebase 再複製一次')
  raw = raw.slice(start, end + 1)
  raw = raw.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
  raw = raw.replace(/'([^'\\]*)'/g, (_all, body) => JSON.stringify(body))
  raw = raw.replace(/,(\s*[}\]])/g, '$1')
  try {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad')
    return data
  } catch {
    throw new Error('這段設定沒辦法讀。請貼 firebaseConfig 的大括號，或連同外面的 script 整段貼上。')
  }
}

function requireHttpsOrigin(value, label) {
  let url
  try { url = new URL(value) } catch { throw new Error(`${label} 不是網址`) }
  if (url.protocol !== 'https:') throw new Error(`${label} 需要 https`)
  if (url.username || url.password || url.search || url.hash) throw new Error(`${label} 格式不對`)
  if (url.pathname !== '/' && url.pathname !== '') throw new Error(`${label} 路徑不對`)
  return url
}

export function parseFirebaseConfig(text) {
  const source = typeof text === 'string' ? looseObject(text) : text
  if (!source || typeof source !== 'object') throw new Error('請貼上 Firebase 的網頁設定')
  const config = {
    apiKey: String(source.apiKey || '').trim(),
    authDomain: String(source.authDomain || '').trim(),
    projectId: String(source.projectId || '').trim(),
    databaseURL: String(source.databaseURL || '').trim(),
    appId: String(source.appId || '').trim(),
  }
  if (!/^[a-z][a-z0-9-]{4,62}$/.test(config.projectId)) {
    throw new Error('projectId 格式不對')
  }
  const domains = [`${config.projectId}.firebaseapp.com`, `${config.projectId}.web.app`]
  if (!domains.includes(config.authDomain)) throw new Error('authDomain 要是這個專案的 firebaseapp.com 或 web.app')
  if (!config.apiKey || config.apiKey.length > 200 || /\s/.test(config.apiKey)) throw new Error('apiKey 格式不對')
  if (!/^\d+:\d+:web:[a-f0-9]+$/i.test(config.appId)) throw new Error('appId 格式不對')
  if (!config.databaseURL) throw new Error('設定裡沒有 databaseURL。請先建立 Realtime Database，再重新複製網頁設定')
  const database = requireHttpsOrigin(config.databaseURL, 'databaseURL')
  const host = database.hostname
  const allowed = host.endsWith('.firebaseio.com') || host.endsWith('.firebasedatabase.app')
  if (!allowed) throw new Error('databaseURL 要指向 Realtime Database')
  config.databaseURL = database.origin
  return config
}

export function loadFirebaseSettings() {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return parseFirebaseConfig(raw)
  } catch {
    return null
  }
}

export function saveFirebaseSettings(config) {
  const clean = parseFirebaseConfig(JSON.stringify(config))
  localStorage.setItem(STORAGE_KEY, JSON.stringify(clean))
  return clean
}

function bytesToBase64Url(bytes) {
  let bin = ''
  for (const byte of bytes) bin += String.fromCharCode(byte)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(text) {
  const pad = text.length % 4 === 0 ? '' : '='.repeat(4 - (text.length % 4))
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + pad)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return bytes
}

export function makeJoinKey(config, code) {
  const clean = parseFirebaseConfig(JSON.stringify(config))
  const json = JSON.stringify({ firebase: clean, code })
  return KEY_PREFIX + bytesToBase64Url(new TextEncoder().encode(json))
}

export function readJoinKey(raw) {
  const text = String(raw || '').replace(/^#/, '').trim()
  if (!text.startsWith(KEY_PREFIX)) return null
  try {
    const json = new TextDecoder().decode(base64UrlToBytes(text.slice(KEY_PREFIX.length)))
    const data = JSON.parse(json)
    const firebase = parseFirebaseConfig(JSON.stringify(data.firebase))
    const code = String(data.code || '').toUpperCase()
    if (!/^[A-Z0-9]{8}$/.test(code)) return null
    return { firebase, code }
  } catch {
    return null
  }
}
