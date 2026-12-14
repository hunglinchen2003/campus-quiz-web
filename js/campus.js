import { apiUrl, qrDataUrl } from './site.js'

const NODES = {
  gate: { x: 50, y: 93 },
  south: { x: 50, y: 82 },
  west: { x: 18, y: 82 },
  east: { x: 82, y: 82 },
  play: { x: 90, y: 90 },
  fountain: { x: 50, y: 70 },
  westmid: { x: 28, y: 66 },
  bench: { x: 38, y: 60 },
  eastmid: { x: 74, y: 66 },
  lib: { x: 12, y: 56 },
  gym: { x: 88, y: 56 },
  steps: { x: 50, y: 54 },
}

const LOOPS = [
  ['gate', 'south', 'fountain', 'steps', 'fountain', 'south'],
  ['west', 'south', 'east', 'play', 'east', 'south'],
  ['lib', 'westmid', 'bench', 'fountain', 'westmid'],
  ['gym', 'eastmid', 'fountain', 'eastmid'],
  ['west', 'westmid', 'steps', 'fountain', 'south'],
  ['play', 'east', 'eastmid', 'gym', 'eastmid', 'east'],
]

const PHRASES = ['早安！', '要上課了', '我們去圖書館', '今天陽光真好', '等等我', '下課去打球', '這朵花好香']

const CROWD = [
  ['c1', 'short', '#e25b45', '#f6d3b0'],
  ['c2', 'long', '#3a7ca5', '#e8b896'],
  ['c3', 'twin', '#d46a9a', '#f6d3b0'],
  ['c4', 'bun', '#6b5b95', '#c68642'],
  ['c5', 'cap', '#e39b2b', '#8d5524'],
  ['c6', 'glasses', '#3d8b6e', '#e8b896'],
  ['c7', 'sport', '#2f6f8f', '#f6d3b0'],
  ['c8', 'bow', '#c47b4a', '#c68642'],
  ['c9', 'short', '#3d8b6e', '#8d5524'],
  ['c10', 'long', '#e25b45', '#e8b896'],
]

const BANNERS = {
  lobby: '自由時間',
  countdown: '準備搶答',
  question: '搶答進行中',
  stats: '成績公布',
  finished: '本日排名',
}

function hash(value) {
  let h = 2166136261
  for (const ch of String(value)) {
    h ^= ch.codePointAt(0)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function buildPath(nodeIds) {
  const pts = nodeIds.map((id) => ({ ...NODES[id] }))
  pts.push({ ...pts[0] })
  const cum = [0]
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  }
  return { pts, cum, total: cum[cum.length - 1] || 1 }
}

function pointAt(path, unit) {
  let dist = unit * path.total
  for (let i = 0; i < path.pts.length - 1; i += 1) {
    const seg = path.cum[i + 1] - path.cum[i]
    if (dist <= seg || i === path.pts.length - 2) {
      const t = seg === 0 ? 0 : Math.min(1, dist / seg)
      return {
        x: path.pts[i].x + (path.pts[i + 1].x - path.pts[i].x) * t,
        y: path.pts[i].y + (path.pts[i + 1].y - path.pts[i].y) * t,
      }
    }
    dist -= seg
  }
  return path.pts[0]
}

function glide(from, to, now, start, duration = 1600) {
  if (!start) return { ...to }
  const t = Math.min(1, Math.max(0, (now - start) / duration))
  const s = t * t * (3 - 2 * t)
  return { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s }
}

function makePerson(opts) {
  const sprite = document.createElement('div')
  const gender = opts.gender === 'male' || opts.gender === 'female' || opts.gender === 'other' ? opts.gender : 'other'
  sprite.className = `sprite look-${opts.look || 'short'} gender-${gender}`
  sprite.style.setProperty('--shirt', opts.color || '#3a7ca5')
  sprite.style.setProperty('--skin', opts.skin || '#f6d3b0')
  if (opts.look === 'teacher') sprite.style.setProperty('--hair', '#6d6a75')
  sprite.innerHTML = `
    <div class="leg l"></div><div class="leg r"></div>
    <div class="arm l"></div><div class="arm r"></div>
    <div class="torso"></div>
    <div class="skirt"></div>
    <div class="head">
      <div class="hair"></div>
      <div class="lock l"></div><div class="lock r"></div>
      <div class="pigtail l"></div><div class="pigtail r"></div>
      <div class="bun"></div><div class="bow"></div><div class="cap"></div><div class="band"></div>
      <div class="face"><i class="eye l"></i><i class="eye r"></i><i class="mouth"></i><i class="specs"></i></div>
    </div>
    <div class="pointer"></div>`
  const delay = (hash(`${opts.look}${opts.color}`) % 30) / 10
  sprite.querySelectorAll('.eye').forEach((eye) => { eye.style.animationDelay = `${delay}s` })
  return sprite
}

function makeDog() {
  const sprite = document.createElement('div')
  sprite.className = 'sprite kind-dog'
  sprite.innerHTML = '<i class="dog-tail"></i><i class="dog-body"></i><i class="dog-head"><b class="ear l"></b><b class="ear r"></b><b class="nose"></b></i>'
  return sprite
}

function makeCat() {
  const sprite = document.createElement('div')
  sprite.className = 'sprite kind-cat'
  sprite.innerHTML = '<i class="cat-tail"></i><i class="cat-body"></i><i class="cat-head"><b class="ear l"></b><b class="ear r"></b></i>'
  return sprite
}

function createActor(spec) {
  const actor = document.createElement('div')
  actor.className = 'actor'
  const shadow = document.createElement('div')
  shadow.className = 'shadow'
  const tag = document.createElement('div')
  tag.className = 'tag'
  tag.hidden = !spec.name
  if (spec.name) tag.textContent = spec.name
  const talk = document.createElement('div')
  talk.className = 'talk'
  const wrap = document.createElement('div')
  wrap.className = 'sprite-wrap'
  const sprite = spec.kind === 'dog' ? makeDog() : spec.kind === 'cat' ? makeCat() : makePerson(spec)
  wrap.append(sprite)
  actor.append(shadow, tag, talk, wrap)
  return { el: actor, tag, talk, wrap, sprite }
}

export function createPreview(opts) {
  const box = document.createElement('div')
  box.className = 'preview-box'
  const actor = createActor({ ...opts, name: '' })
  actor.sprite.classList.add('walking')
  box.append(actor.el)
  return box
}

function sceneMarkup() {
  return `
    <div class="sun"></div>
    <div class="cloud c1"></div><div class="cloud c2"></div><div class="cloud c3"></div>
    <div class="bird b1"><i></i><i></i></div><div class="bird b2"><i></i><i></i></div>
    <div class="hill h1"></div><div class="hill h2"></div>
    <svg class="paths" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path d="M50 54 L50 93" />
      <path d="M18 82 L82 82" />
      <path d="M28 66 L74 66" />
      <path d="M28 66 L12 56" />
      <path d="M74 66 L88 56" />
      <path d="M50 70 L38 60" />
      <path d="M82 82 L90 90" />
      <path d="M50 70 L50 82" />
    </svg>
    <div class="building library"><div class="roof"></div><div class="facade"><div class="plaque">圖書館</div><div class="windows"><i></i><i></i><i></i><i></i></div><div class="door"></div></div></div>
    <div class="building school">
      <div class="flagpole"><i></i></div>
      <div class="roof"></div>
      <div class="clock"><i class="hand hour"></i><i class="hand min"></i></div>
      <div class="facade"><div class="sign-text">榕光校園</div><div class="windows"><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="door"></div></div>
    </div>
    <div class="building gym"><div class="roof"></div><div class="facade"><div class="plaque">體育館</div><div class="windows"><i></i><i></i><i></i><i></i></div><div class="door"></div></div></div>
    <div class="fountain" aria-hidden="true"><i class="ring r1"></i><i class="ring r2"></i><i class="ring r3"></i><b></b></div>
    <div class="bench"></div>
    <div class="playset"><div class="frame"></div><div class="swing a"><i></i><b></b></div><div class="swing b"><i></i><b></b></div></div>
    <div class="flowerbed f1"></div><div class="flowerbed f2"></div>
    <div class="fence left"></div><div class="fence right"></div>
    <div class="pillar p1"></div><div class="pillar p2"></div>
    <div class="bulletin"><em>公告</em><b>自由時間</b></div>
    <div class="zones" aria-hidden="true">
      <div class="zone z0"><b>A</b><span></span><em>0人</em></div>
      <div class="zone z1"><b>B</b><span></span><em>0人</em></div>
      <div class="zone z2"><b>C</b><span></span><em>0人</em></div>
      <div class="zone z3"><b>D</b><span></span><em>0人</em></div>
    </div>
    <div class="join-sign" hidden><img alt="加入校園的 QR code"><b></b><span>掃碼加入</span></div>
    <div class="count-overlay" hidden><span>3</span></div>
    <div class="actors"></div>`
}

export class Campus {
  constructor(root, clock) {
    this.root = root
    this.clock = clock
    this.dead = false
    this.root.classList.add('campus')
    this.root.innerHTML = sceneMarkup()
    this.signText = this.root.querySelector('.sign-text')
    this.banner = this.root.querySelector('.bulletin b')
    this.sign = this.root.querySelector('.join-sign')
    this.qr = this.sign.querySelector('img')
    this.codeText = this.sign.querySelector('b')
    this.countEl = this.root.querySelector('.count-overlay')
    this.countNum = this.countEl.querySelector('span')
    this.hourHand = this.root.querySelector('.hand.hour')
    this.minHand = this.root.querySelector('.hand.min')
    this.layer = this.root.querySelector('.actors')
    this.zones = this.root.querySelector('.zones')
    this.zoneEls = [...this.root.querySelectorAll('.zone')]
    this.trees = [[7, 72], [24, 74], [64, 73], [94, 70], [8, 48], [76, 46]]
    for (const [x, y] of this.trees) {
      const tree = document.createElement('div')
      tree.className = 'tree'
      tree.style.left = `${x}%`
      tree.style.top = `${y}%`
      tree.innerHTML = '<i></i><b></b>'
      this.root.insertBefore(tree, this.layer)
    }
    this.state = {
      phase: 'lobby',
      people: [],
      className: '榕光校園',
      teacherName: '老師',
      phaseAt: Date.now(),
      gatherAt: 0,
      serverNow: Date.now(),
    }
    this.highlightId = null
    this.showQR = false
    this.players = new Map()
    this.ambient = []
    this.countShown = 0
    this.lastTalk = 0
    this.seenCheer = 0
    this.minute = -1
    this.spawnAmbient()
    this.ro = new ResizeObserver(() => this.fit())
    this.ro.observe(this.root)
    this.fit()
    this.frame = () => {
      if (this.dead) return
      this.tick()
      this.raf = requestAnimationFrame(this.frame)
    }
    this.raf = requestAnimationFrame(this.frame)
  }

  fit() {
    const width = this.root.clientWidth || 800
    let scale = Math.max(0.85, Math.min(2.35, width / 560))
    const phase = this.state?.phase
    if (phase === 'question' || phase === 'stats') scale = Math.min(scale, 1.15)
    this.root.style.setProperty('--actor', scale.toFixed(3))
  }

  destroy() {
    this.dead = true
    cancelAnimationFrame(this.raf)
    this.ro?.disconnect()
    this.root.replaceChildren()
  }

  spawnAmbient() {
    const add = (spec) => {
      const motion = spec.motion || this.motion(spec.id, spec.loop, spec.period)
      const actor = createActor(spec)
      const rec = { ...spec, ...motion, ...actor, path: buildPath(motion.loopIds), person: null }
      if (spec.kind !== 'teacher') actor.el.classList.add('is-ambient')
      this.layer.append(actor.el)
      this.ambient.push(rec)
      actor.sprite.classList.add('arrive')
      setTimeout(() => actor.sprite.classList.remove('arrive'), 480)
    }
    add({
      id: 'teacher',
      kind: 'teacher',
      look: 'teacher',
      color: '#243656',
      skin: '#f6d3b0',
      name: '老師',
      motion: { loopIds: ['steps', 'fountain', 'bench'], period: 22000, phase: 0.2 },
    })
    add({
      id: 'dog',
      kind: 'dog',
      name: '阿黃',
      motion: { loopIds: ['gate', 'south', 'west', 'south', 'east', 'play', 'east'], period: 14000, phase: 0.15 },
    })
    add({
      id: 'cat',
      kind: 'cat',
      name: '米粒',
      motion: { loopIds: ['lib', 'westmid', 'bench'], period: 32000, phase: 0.4 },
    })
    for (const [id, look, color, skin] of CROWD) {
      add({ id, kind: 'crowd', look, color, skin, name: '' })
    }
  }

  motion(id, loopIds, period) {
    const h = hash(id)
    return {
      loopIds: loopIds || LOOPS[h % LOOPS.length],
      period: period || 26000 + (h % 14000),
      phase: (h % 997) / 997,
    }
  }

  sync(state, opts = {}) {
    if (!state) return
    this.state = state
    this.highlightId = opts.highlightId || null
    this.showQR = Boolean(opts.showQR)
    this.signText.textContent = state.className || '榕光校園'
    const arrivals = (state.people || []).filter((person) => person.connected !== false && !person.isBot && !String(person.id || '').startsWith('bot-'))
    const bulletin = this.root.querySelector('.bulletin')
    if ((state.phase || 'lobby') === 'lobby' && arrivals.length) {
      bulletin.classList.add('has-arrivals')
      const names = arrivals.map((person) => person.nickname)
      const shown = names.slice(0, 6).join('、')
      this.banner.textContent = names.length > 6 ? `${shown} 等 ${names.length} 人加入了` : `${shown} 加入了`
    } else {
      bulletin.classList.remove('has-arrivals')
      this.banner.textContent = BANNERS[state.phase] || '自由時間'
    }
    this.root.classList.remove('phase-lobby', 'phase-countdown', 'phase-question', 'phase-stats', 'phase-finished')
    this.root.classList.add(`phase-${state.phase || 'lobby'}`)
    this.root.classList.toggle('no-qr', !this.showQR)
    if (this.showQR && state.code) {
      this.sign.hidden = false
      const link = state.joinUrl && String(state.joinUrl).includes('#') ? state.joinUrl : ''
      const key = link || state.code
      if (this.qr.dataset.key !== key) {
        this.qr.dataset.key = key
        if (link) {
          const ticket = key
          qrDataUrl(link).then((src) => {
            if (this.qr.dataset.key === ticket) this.qr.src = src
          }).catch(() => {
            if (this.qr.dataset.key === ticket) this.qr.src = apiUrl(`api/qr-link?url=${encodeURIComponent(link)}`)
          })
        } else {
          this.qr.src = apiUrl(`api/qr/${state.code}`)
        }
      }
      this.codeText.textContent = state.code
    } else {
      this.sign.hidden = true
    }
    const teacher = this.ambient.find((rec) => rec.id === 'teacher')
    if (teacher) {
      teacher.tag.hidden = false
      teacher.tag.textContent = state.teacherName || '老師'
    }
    if (state.phase !== 'lobby') {
      for (const rec of this.ambient) rec.el.classList.remove('talking')
    }
    this.paintZones(state)
    this.ensurePlayers(state.people || [])
    this.fit()
    if (state.phase === 'stats' && this.seenCheer !== state.phaseAt) {
      this.seenCheer = state.phaseAt
      this.cheer()
    }
  }

  ensurePlayers(people) {
    const ids = new Set(people.map((person) => person.id))
    for (const [id, rec] of this.players) {
      if (!ids.has(id)) {
        rec.el.remove()
        this.players.delete(id)
      }
    }
    for (const person of people) {
      let rec = this.players.get(person.id)
      if (!rec) {
        const motion = this.motion(person.id)
        const actor = createActor({ ...person, name: person.nickname, kind: 'student' })
        rec = { id: person.id, kind: 'player', ...motion, ...actor, path: buildPath(motion.loopIds) }
        this.layer.append(actor.el)
        this.players.set(person.id, rec)
        actor.sprite.classList.add('arrive')
        setTimeout(() => actor.sprite.classList.remove('arrive'), 480)
      }
      rec.person = person
      rec.tag.hidden = false
      rec.tag.replaceChildren()
      if (person.fastest) rec.tag.append(Object.assign(document.createElement('span'), { textContent: '⚡ ' }))
      if (this.state.phase === 'finished' && person.rank === 1) rec.tag.append(Object.assign(document.createElement('span'), { textContent: '🥇 ' }))
      else if (this.state.phase === 'finished' && person.rank === 2) rec.tag.append(Object.assign(document.createElement('span'), { textContent: '🥈 ' }))
      else if (this.state.phase === 'finished' && person.rank === 3) rec.tag.append(Object.assign(document.createElement('span'), { textContent: '🥉 ' }))
      rec.tag.append(document.createTextNode(person.nickname))
      rec.el.classList.toggle('me', person.id === this.highlightId)
      rec.el.classList.toggle('offline', person.connected === false)
      rec.el.dataset.choice = Number.isInteger(person.choice) ? String(person.choice) : ''
      if (this.state.phase === 'question' || this.state.phase === 'countdown' || this.state.phase === 'stats') {
        rec.el.classList.remove('talking')
      }
    }
  }

  cheer() {
    for (const rec of this.players.values()) {
      const person = rec.person
      if (!person || person.lastGain == null) continue
      rec.wrap.classList.remove('hop', 'shake')
      if (person.lastCorrect) rec.wrap.classList.add('hop')
      else rec.wrap.classList.add('shake')
      const floater = document.createElement('div')
      floater.className = `floater ${person.lastGain > 0 ? 'good' : 'bad'}`
      floater.textContent = person.lastGain > 0 ? `+${person.lastGain}` : '+0'
      rec.el.append(floater)
      setTimeout(() => floater.remove(), 1400)
    }
  }

  loopPoint(rec, time) {
    const unit = (((time % rec.period) / rec.period) + rec.phase) % 1
    return pointAt(rec.path, unit)
  }

  paintZones(state) {
    const quiz = state.phase === 'question' || state.phase === 'stats'
    this.zones.setAttribute('aria-hidden', quiz ? 'false' : 'true')
    if (!quiz) return
    const options = state.question?.options || []
    const counts = [0, 0, 0, 0]
    for (const person of state.people || []) {
      if (Number.isInteger(person.choice)) counts[person.choice] += 1
    }
    const correct = state.phase === 'stats' && Number.isInteger(state.question?.correctIndex)
      ? state.question.correctIndex
      : -1
    const hideCount = state.phase === 'question' && state.showZoneCounts === false
    this.zoneEls.forEach((el, index) => {
      el.querySelector('span').textContent = options[index] || ''
      const count = el.querySelector('em')
      count.hidden = hideCount
      count.textContent = `${counts[index]}人`
      el.classList.toggle('is-correct', correct === index)
    })
  }

  groupIds(choice) {
    return (this.state.people || [])
      .filter((person) => (choice == null ? !Number.isInteger(person.choice) : person.choice === choice))
      .map((person) => person.id)
      .sort()
  }

  scatter(ids, id, base, spanX, spanY) {
    const index = Math.max(0, ids.indexOf(id))
    const count = Math.max(1, ids.length)
    const cols = count <= 2 ? count : Math.min(4, Math.ceil(Math.sqrt(count)))
    const rows = Math.ceil(count / cols)
    const col = index % cols
    const row = Math.floor(index / cols)
    const x = base.x + (cols === 1 ? 0 : (col / (cols - 1) - 0.5) * spanX)
    const y = base.y + (rows === 1 ? 0 : (row / (rows - 1) - 0.5) * spanY)
    return { x, y }
  }

  waitingSpot(id) {
    return this.scatter(this.groupIds(null), id, { x: 50, y: 78 }, 10, 14)
  }

  zoneSpot(choice, id) {
    const bases = [
      { x: 28, y: 68 },
      { x: 72, y: 68 },
      { x: 28, y: 90 },
      { x: 72, y: 90 },
    ]
    return this.scatter(this.groupIds(choice), id, bases[choice] || bases[0], 18, 6)
  }

  aim(rec, now, target, key) {
    if (rec.spotKey !== key) {
      rec.spotKey = key
      rec.from = { x: rec.x ?? target.x, y: rec.y ?? target.y }
      rec.goalAt = now
    }
    return glide(rec.from, target, now, rec.goalAt, 1100)
  }

  slot(id) {
    const ids = [...this.players.keys()].sort()
    const index = Math.max(0, ids.indexOf(id))
    const row = Math.floor(index / 8)
    const col = index % 8
    const count = Math.min(8, ids.length - row * 8)
    const gap = 64 / (count + 1)
    return { x: 18 + gap * (col + 1), y: 82 + row * 5 }
  }

  podium(id) {
    const list = [...this.players.values()].map((rec) => rec.person).filter(Boolean)
      .sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1))
    const person = this.players.get(id)?.person
    if (!person) return { x: 50, y: 82 }
    if (person.rank <= 3) {
      const same = list.filter((item) => item.rank === person.rank)
      const j = Math.max(0, same.findIndex((item) => item.id === id))
      const base = { 1: [50, 76], 2: [36, 80], 3: [64, 80] }[person.rank]
      return { x: base[0] + (j - (same.length - 1) / 2) * 7, y: base[1] }
    }
    const rest = list.filter((item) => item.rank > 3)
    const j = Math.max(0, rest.findIndex((item) => item.id === id))
    const gap = 70 / (rest.length + 1)
    return { x: 15 + gap * (j + 1), y: 88 }
  }

  position(rec, now) {
    const loopNow = this.loopPoint(rec, now)
    const phase = this.state.phase
    const quiz = phase === 'question' || phase === 'stats'
    if (rec.kind === 'crowd' || rec.kind === 'dog' || rec.kind === 'cat') {
      rec.spotKey = 'loop'
      return loopNow
    }
    if (rec.kind === 'teacher') {
      if (quiz) return this.aim(rec, now, { x: 50, y: 50 }, 'watch')
      if (phase === 'countdown') return this.aim(rec, now, { x: 68, y: 56 }, 'gather-teacher')
      if (phase === 'finished') return this.aim(rec, now, { x: 80, y: 78 }, 'podium-teacher')
      rec.spotKey = 'loop'
      return loopNow
    }
    if (phase === 'countdown') return this.aim(rec, now, this.slot(rec.id), `line-${rec.id}`)
    if (quiz) {
      const choice = rec.person?.choice
      if (!Number.isInteger(choice)) {
        const ids = this.groupIds(null)
        return this.aim(rec, now, this.waitingSpot(rec.id), `wait-${Math.max(0, ids.indexOf(rec.id))}`)
      }
      const ids = this.groupIds(choice)
      return this.aim(rec, now, this.zoneSpot(choice, rec.id), `z${choice}-${Math.max(0, ids.indexOf(rec.id))}`)
    }
    if (phase === 'finished') return this.aim(rec, now, this.podium(rec.id), `pod-${rec.person?.rank}`)
    rec.spotKey = 'loop'
    return loopNow
  }

  place(rec, pos) {
    rec.el.style.left = `${pos.x.toFixed(2)}%`
    rec.el.style.top = `${pos.y.toFixed(2)}%`
    rec.el.style.zIndex = String(20 + Math.round(pos.y))
    const dx = pos.x - (rec.x ?? pos.x)
    if (Math.abs(dx) > 0.015) rec.wrap.classList.toggle('face-left', dx < 0)
    const moving = Math.hypot(dx, pos.y - (rec.y ?? pos.y)) > 0.012
    if (!rec.sprite.classList.contains('arrive')) rec.sprite.classList.toggle('walking', moving)
    rec.x = pos.x
    rec.y = pos.y
  }

  tick() {
    const now = this.clock ? this.clock.now() : Date.now()
    for (const rec of this.ambient) this.place(rec, this.position(rec, now))
    for (const rec of this.players.values()) this.place(rec, this.position(rec, now))
    this.tickClock()
    this.tickCount(now)
    this.tickTalk(now)
  }

  tickClock() {
    const date = new Date()
    if (date.getMinutes() === this.minute && date.getHours() === this.hour) return
    this.minute = date.getMinutes()
    this.hour = date.getHours()
    const hours = this.hour % 12
    this.hourHand.style.transform = `rotate(${hours * 30 + this.minute * 0.5}deg)`
    this.minHand.style.transform = `rotate(${this.minute * 6}deg)`
  }

  tickCount(now) {
    if (this.state.phase !== 'countdown') {
      this.countEl.hidden = true
      this.countShown = 0
      return
    }
    const left = Math.ceil((this.state.phaseAt + 3000 - now) / 1000)
    if (left < 1 || left > 3) {
      this.countEl.hidden = true
      return
    }
    this.countEl.hidden = false
    if (this.countShown !== left) {
      this.countShown = left
      this.countNum.textContent = String(left)
      this.countNum.classList.remove('pop')
      void this.countNum.offsetWidth
      this.countNum.classList.add('pop')
    }
  }

  tickTalk(now) {
    if (this.state.phase !== 'lobby' || now - this.lastTalk < 5200) return
    this.lastTalk = now
    const pool = this.ambient.filter((rec) => rec.kind === 'crowd')
    const rec = pool[Math.floor(Math.random() * pool.length)]
    if (!rec) return
    rec.talk.textContent = PHRASES[Math.floor(Math.random() * PHRASES.length)]
    rec.el.classList.add('talking')
    setTimeout(() => rec.el.classList.remove('talking'), 2400)
  }
}
