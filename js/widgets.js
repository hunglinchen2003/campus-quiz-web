import { el, toast } from './dom.js'

const LETTERS = ['A', 'B', 'C', 'D']

function chipNodes(people) {
  if (!people.length) return [el('span', { class: 'hint', text: '等待第一位同學' })]
  const nodes = people.slice(0, 24).map((person) => {
    const chip = el('span', { class: 'chip', text: person.nickname })
    chip.style.borderColor = person.color
    return chip
  })
  if (people.length > 24) nodes.push(el('span', { class: 'chip', text: `+${people.length - 24}` }))
  return nodes
}

function sortedPeople(people) {
  return [...people].sort((a, b) => a.rank - b.rank || a.nickname.localeCompare(b.nickname, 'zh-Hant'))
}

function visibleBoard(people, meId) {
  const sorted = sortedPeople(people)
  const top = sorted.slice(0, 8)
  if (meId && !top.some((person) => person.id === meId)) {
    const mine = sorted.find((person) => person.id === meId)
    if (mine) top.push(mine)
  }
  return top
}

function renderBoard(people, meId) {
  const list = el('ol', { class: 'board' })
  for (const person of visibleBoard(people, meId)) {
    const row = el('li', { class: person.id === meId ? 'me' : '' })
    row.append(el('span', { class: 'rank', text: person.rank }))
    const who = el('span', { class: 'who', text: person.nickname })
    who.style.color = person.color
    row.append(who)
    if (person.fastest) row.append(el('span', { class: 'bolt', text: '搶答' }))
    if (person.lastGain > 0) row.append(el('span', { class: 'gain', text: `+${person.lastGain}` }))
    else if (person.lastGain === 0) row.append(el('span', { class: 'gain bad', text: '+0' }))
    row.append(el('b', { text: String(person.score) }))
    list.append(row)
  }
  return list
}

function renderLlm(state, mode) {
  const llm = state.llm || { status: 'idle' }
  if (llm.status === 'loading') {
    return el('div', { class: 'llm-box' }, el('span', { class: 'spin' }), ' 正在把大家的問題整理成一份回答…')
  }
  if (llm.status === 'error') return el('div', { class: 'llm-box warn', text: llm.error || '彙整失敗' })
  if (llm.status === 'ready' && llm.result) {
    const box = el('div', { class: 'llm-box' })
    box.append(el('h3', { text: '大家的問題，整理成這些' }))
    if (llm.result.themes?.length) {
      const themes = el('ul')
      for (const theme of llm.result.themes) themes.append(el('li', { text: theme }))
      box.append(themes)
    }
    box.append(el('h3', { text: '統一回答' }))
    box.append(el('p', { class: 'llm-answer', text: llm.result.answer }))
    return box
  }
  if (state.askCount > 0) {
    const hint = mode === 'student'
      ? `已收到 ${state.askCount} 則提問，等老師彙整`
      : `已收到 ${state.askCount} 則提問。看過「同學」分頁後，可以按彙整提問。`
    return el('p', { class: 'hint', text: hint })
  }
  if (mode === 'student') return el('p', { class: 'hint', text: '有哪裡不懂，可以寫在下面，老師會請 AI 整理成一份回答。' })
  return el('p', { class: 'hint', text: '同學提問後，按「彙整提問」會出現在這裡。' })
}

function askStatus(state) {
  if (!state.me) return ''
  if (state.me.askCount >= 2) return '這一題的兩個問題都送出了'
  if (state.me.askCount === 1) return '已送出 1 則，還可以再提 1 則'
  return ''
}

function resultBanner(me) {
  if (!me) return null
  if (me.lastCorrect === true) return el('div', { class: 'result-banner good', text: `答對了！這題 +${me.lastGain || 0}` })
  if (me.lastCorrect === false) return el('div', { class: 'result-banner bad', text: '這題答錯了' })
  return el('div', { class: 'result-banner miss', text: '時間到，這題未作答' })
}

export class StageView {
  constructor(root, { mode, clock, onAction, onPick, onAsk }) {
    this.root = root
    this.mode = mode
    this.clock = clock
    this.onAction = onAction || (() => {})
    this.onPick = onPick || (() => {})
    this.onAsk = onAsk || (() => {})
    this.state = null
    this.key = ''
    this.actionSig = ''
    this.lockedChoice = null
    this.root.classList.add('stage-root')
    this.card = el('section', { class: 'stage-card' })
    this.hostNote = el('p', { class: 'host-note', text: '老師暫時離線，畫面會再接上', hidden: true })
    this.top = el('div', { class: 'stage-top' })
    this.phaseLabel = el('div', { class: 'phase-label', text: '校園' })
    this.timer = el('div', { class: 'timer', hidden: true }, el('div', { class: 'timer-bar' }))
    this.timerBar = this.timer.querySelector('.timer-bar')
    this.timerNum = el('span', { class: 'timer-num', text: '' })
    this.actions = el('div', { class: 'host-actions' })
    this.top.append(this.phaseLabel, this.timer, this.timerNum, this.actions)
    this.body = el('div', { class: 'stage-body' })
    this.card.append(this.hostNote, this.top, this.body)
    this.root.append(this.card)
    const loop = () => {
      this.paintTimer()
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  destroy() {
    cancelAnimationFrame(this.raf)
  }

  paint(state) {
    if (!state) return
    this.state = state
    const key = this.stageKey(state)
    if (key !== this.key) {
      this.key = key
      this.lockedChoice = null
      this.body.replaceChildren(this.renderBody(state))
      this.bindBody()
      if (this.mode === 'student' && state.me?.answered) this.applyLock(state.me.choice)
    } else {
      this.patch(state)
    }
    this.paintHeader(state)
    this.paintActions(state)
  }

  stageKey(state) {
    if (state.phase === 'lobby') return `lobby-${state.code}`
    if (state.phase === 'countdown') return `count-${state.question?.index}`
    if (state.phase === 'question') return `q-${state.question?.index}`
    if (state.phase === 'stats') return `stats-${state.question?.index}`
    if (state.phase === 'finished') return `done-${state.question?.index}`
    return state.phase
  }

  paintHeader(state) {
    this.hostNote.hidden = Boolean(state.hostOnline) || this.mode === 'host'
    if (state.phase === 'lobby') this.phaseLabel.textContent = '等待加入'
    else if (state.phase === 'finished') this.phaseLabel.textContent = '總排名'
    else if (state.question) this.phaseLabel.textContent = `第 ${state.question.number} / ${state.question.total} 題`
    else this.phaseLabel.textContent = '校園'
    const live = state.phase === 'question' || state.phase === 'countdown'
    this.timer.hidden = !live
    this.timerNum.hidden = !live
  }

  paintActions(state) {
    if (this.mode !== 'host') {
      this.actions.hidden = true
      return
    }
    this.actions.hidden = false
    const buttons = []
    if (state.phase === 'lobby') buttons.push(['start', '開始搶答', 'accent'])
    if (state.phase === 'countdown') buttons.push(['end', '立即出題', ''])
    if (state.phase === 'question') buttons.push(['end', '結束作答', 'accent'])
    if (state.phase === 'stats' || state.phase === 'finished') buttons.push(['summarize', '彙整提問', 'good'])
    if (state.phase === 'stats') {
      const last = state.question && state.question.number >= state.question.total
      buttons.push([last ? 'finish' : 'next', last ? '公布總排名' : '下一題', 'accent'])
    }
    if (state.phase === 'finished') buttons.push(['reset', '再來一輪', ''])
    const sig = buttons.map((item) => item.join(':')).join('|')
    if (sig === this.actionSig) return
    this.actionSig = sig
    this.actions.replaceChildren(...buttons.map(([name, label, tone]) => {
      const button = el('button', { class: `btn ${tone}`.trim(), type: 'button', text: label })
      button.addEventListener('click', () => this.onAction(name))
      return button
    }))
  }

  paintTimer() {
    const state = this.state
    if (!state) return
    const now = this.clock ? this.clock.now() : Date.now()
    if (state.phase === 'question') {
      const total = state.timeLimit * 1000
      const left = Math.max(0, state.phaseAt + total - now)
      this.timerNum.textContent = String(Math.ceil(left / 1000))
      this.timerBar.style.transform = `scaleX(${total ? left / total : 0})`
      this.timerBar.classList.toggle('danger', left <= 5000)
    } else if (state.phase === 'countdown') {
      const left = Math.max(0, state.phaseAt + 3000 - now)
      this.timerNum.textContent = String(Math.max(1, Math.ceil(left / 1000)))
      this.timerBar.style.transform = `scaleX(${left / 3000})`
      this.timerBar.classList.remove('danger')
    }
  }

  patch(state) {
    if (state.phase === 'lobby') {
      const count = this.body.querySelector('[data-count]')
      if (count) count.textContent = `${state.onlineCount} 人在校園裡`
      const chips = this.body.querySelector('[data-chips]')
      if (chips) chips.replaceChildren(...chipNodes(state.people))
      const lan = this.body.querySelector('[data-url="lan"]')
      if (lan) {
        lan.textContent = state.joinUrl
        lan.parentElement?.querySelector('[data-copy]')?.setAttribute('data-copy', state.joinUrl)
      }
    } else if (state.phase === 'question') {
      const node = this.body.querySelector('[data-answered]')
      if (node) node.textContent = `${state.answeredCount} / ${state.playerCount} 人已作答`
      if (this.mode === 'student' && state.me?.answered) this.applyLock(state.me.choice)
    } else if (state.phase === 'stats' || state.phase === 'finished') {
      const slot = this.body.querySelector('[data-llm]')
      if (slot) slot.replaceChildren(renderLlm(state, this.mode))
      const status = this.body.querySelector('[data-ask-status]')
      if (status) status.textContent = askStatus(state)
      const input = this.body.querySelector('.ask-form input')
      if (input && state.me) input.disabled = state.me.askCount >= 2
    }
  }

  renderBody(state) {
    if (state.phase === 'lobby') return this.mode === 'student' ? this.studentWait(state) : this.lobby(state)
    if (state.phase === 'countdown') return this.countdown(state)
    if (state.phase === 'question') return this.question(state)
    if (state.phase === 'stats') return this.stats(state)
    return this.finished(state)
  }

  lobby(state) {
    const box = el('div', { class: 'lobby' })
    box.append(el('p', { class: 'eyebrow', text: state.className || '校園' }))
    box.append(el('div', { class: 'huge-code', text: state.code || '----' }))
    box.append(el('p', { class: 'hint', text: '手機請連這個網址，需跟這台電腦同一個 Wi-Fi' }))
    const lanRow = el('div', { class: 'link-row' })
    lanRow.append(el('span', { 'data-url': 'lan', text: state.joinUrl || '' }))
    if (this.mode === 'host') lanRow.append(el('button', { class: 'btn tiny', type: 'button', 'data-copy': state.joinUrl || '', text: '複製' }))
    box.append(lanRow)
    if (this.mode === 'host') {
      box.append(el('p', { class: 'hint', text: '這台電腦也可以開' }))
      const localRow = el('div', { class: 'link-row' })
      localRow.append(el('span', { text: state.localUrl || '' }))
      localRow.append(el('button', { class: 'btn tiny', type: 'button', 'data-copy': state.localUrl || '', text: '複製' }))
      box.append(localRow)
    }
    box.append(el('p', {
      class: state.lan ? 'hint' : 'warn',
      text: state.lan
        ? '左下角 QR code 給同學掃。題目請在控制台設定，或先載入範例。'
        : '沒有偵測到區網。請讓手機和電腦使用同一個 Wi-Fi，並允許 Node.js 通過防火牆。',
    }))
    box.append(el('p', { class: 'count-line', 'data-count': '1', text: `${state.onlineCount} 人在校園裡` }))
    box.append(el('div', { class: 'chips', 'data-chips': '1' }, ...chipNodes(state.people)))
    return box
  }

  studentWait(state) {
    return el('div', { class: 'lobby' },
      el('p', { class: 'eyebrow', text: state.className || '校園' }),
      el('h2', { text: '你已經在校園裡了' }),
      el('p', { text: '小人會在上面走來走去。老師一出題，這裡就變成答題畫面。' }),
      el('p', { class: 'count-line', 'data-count': '1', text: `${state.onlineCount} 人在校園裡` }),
      el('div', { class: 'chips', 'data-chips': '1' }, ...chipNodes(state.people)))
  }

  countdown(state) {
    const question = state.question || { number: 1, total: 1 }
    return el('div', { class: 'countdown-copy' },
      el('p', { class: 'eyebrow', text: `第 ${question.number} 題，共 ${question.total} 題` }),
      el('h2', { text: '準備好了嗎？' }),
      el('p', { text: '題目即將出現。答得又快又對，分數最高。' }))
  }

  question(state) {
    const question = state.question || { text: '', options: [] }
    const box = el('div')
    box.append(el('h2', { class: 'qtext', text: question.text }))
    const grid = el('div', { class: 'opts' })
    question.options.forEach((option, index) => {
      const tag = this.mode === 'student' ? 'button' : 'div'
      const item = el(tag, { class: 'opt', type: tag === 'button' ? 'button' : null, 'data-choice': String(index) })
      item.append(el('span', { class: 'letter', text: LETTERS[index] }), el('span', { text: option }))
      grid.append(item)
    })
    box.append(grid)
    box.append(el('p', { class: 'hint', 'data-answered': '1', text: `${state.answeredCount} / ${state.playerCount} 人已作答` }))
    if (this.mode === 'student') box.append(el('p', { class: 'picked-note', 'data-picked': '1', text: '' }))
    return box
  }

  stats(state) {
    const question = state.question
    const box = el('div')
    if (this.mode === 'student') {
      const banner = resultBanner(state.me)
      if (banner) box.append(banner)
      if (state.me) box.append(el('p', { class: 'rank-line', text: `目前第 ${state.me.rank} 名 · ${state.me.score} 分` }))
    }
    if (question) {
      box.append(el('h2', { class: 'qtext', text: question.text }))
      if (Number.isInteger(question.correctIndex)) {
        box.append(el('p', { class: 'answer-line', text: `正解是 ${LETTERS[question.correctIndex]}. ${question.options[question.correctIndex]}` }))
      }
      const correct = state.people.filter((person) => person.lastCorrect === true).length
      const wrong = state.people.filter((person) => person.lastCorrect === false).length
      const miss = state.people.length - correct - wrong
      box.append(el('p', { class: 'hint', text: `答對 ${correct} 人 · 答錯 ${wrong} 人 · 未作答 ${miss} 人` }))
      const fast = state.people.find((person) => person.fastest)
      if (fast) box.append(el('p', { class: 'fast-line', text: `搶答王：${fast.nickname}` }))
      box.append(this.bars(state))
    }
    box.append(el('h3', { text: '排行榜' }))
    box.append(renderBoard(state.people, state.me?.id))
    box.append(el('div', { 'data-llm': '1' }, renderLlm(state, this.mode)))
    if (this.mode === 'student') box.append(this.askForm(state))
    return box
  }

  finished(state) {
    const box = el('div')
    const top = sortedPeople(state.people).slice(0, 3)
    const visual = top.length === 3 ? [top[1], top[0], top[2]] : top
    const podium = el('div', { class: 'podium' })
    const medals = ['🥈', '🥇', '🥉']
    visual.forEach((person, index) => {
      const place = top.length === 3 ? [2, 1, 3][index] : person.rank
      const card = el('div', { class: `p${place}` })
      card.append(el('div', { class: 'medal', text: top.length === 3 ? medals[index] : '🥇' }))
      card.append(el('strong', { text: person.nickname }))
      card.append(el('span', { text: `${person.score} 分` }))
      podium.append(card)
    })
    if (top.length) box.append(podium)
    if (this.mode === 'student' && state.me) {
      box.append(el('p', { class: 'rank-line', text: `你是第 ${state.me.rank} 名 · ${state.me.score} 分` }))
    }
    box.append(el('h3', { text: '總排名' }))
    box.append(renderBoard(state.people, state.me?.id))
    if (state.question && Number.isInteger(state.question.correctIndex)) {
      box.append(el('p', { class: 'hint', text: `上一題正解：${LETTERS[state.question.correctIndex]}. ${state.question.options[state.question.correctIndex]}` }))
    }
    box.append(el('div', { 'data-llm': '1' }, renderLlm(state, this.mode)))
    if (this.mode === 'student') box.append(this.askForm(state))
    return box
  }

  bars(state) {
    const question = state.question
    const counts = state.distribution || [0, 0, 0, 0]
    const total = counts.reduce((sum, count) => sum + count, 0)
    const wrap = el('div', { class: 'bars' })
    question.options.forEach((option, index) => {
      const row = el('div', { class: 'bar-row' })
      if (index === question.correctIndex) row.classList.add('is-correct')
      if (state.me && state.me.choice === index) row.classList.add('is-mine')
      const pct = total ? Math.round((counts[index] / total) * 100) : 0
      const track = el('div', { class: 'track' })
      const fill = el('div', { class: 'fill' })
      fill.style.width = `${pct}%`
      track.append(fill, el('span', { class: 'opt-label', text: `${option}${index === question.correctIndex ? ' · 正解' : ''}` }))
      row.append(el('span', { class: 'letter', text: LETTERS[index] }), track, el('b', { text: String(counts[index]) }))
      wrap.append(row)
    })
    return wrap
  }

  askForm(state) {
    const form = el('form', { class: 'ask-form' })
    const input = el('input', { maxlength: '120', placeholder: '這題哪裡還不懂？', 'aria-label': '提問' })
    if (state.me?.askCount >= 2) input.disabled = true
    form.append(input, el('button', { class: 'btn', type: 'submit', text: '送出' }))
    return el('div', { class: 'ask-box' },
      el('h3', { text: '我想提問' }),
      form,
      el('p', { class: 'hint', 'data-ask-status': '1', text: askStatus(state) }))
  }

  bindBody() {
    this.body.querySelectorAll('[data-copy]').forEach((button) => {
      button.addEventListener('click', async () => {
        const text = button.getAttribute('data-copy') || ''
        try {
          await navigator.clipboard.writeText(text)
          toast('已複製')
        } catch {
          toast(text)
        }
      })
    })
    this.body.querySelectorAll('.opt').forEach((button) => {
      if (button.tagName !== 'BUTTON') return
      button.addEventListener('click', () => {
        if (this.lockedChoice != null) return
        const choice = Number(button.dataset.choice)
        this.applyLock(choice)
        this.onPick(choice)
      })
    })
    const form = this.body.querySelector('.ask-form')
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault()
        const input = form.querySelector('input')
        const text = input.value.trim()
        if (!text) return
        this.onAsk(text)
        input.value = ''
      })
    }
  }

  applyLock(choice) {
    this.lockedChoice = choice
    this.body.querySelectorAll('.opt').forEach((button, index) => {
      button.disabled = true
      button.classList.toggle('picked', index === choice)
    })
    const note = this.body.querySelector('[data-picked]')
    if (note) note.textContent = '答案已送出，等老師公布'
  }
}

export function burst() {
  const layer = document.createElement('div')
  layer.className = 'confetti'
  const colors = ['#e25b45', '#e39b2b', '#3d8b6e', '#3a7ca5', '#d46a9a', '#fffaf3']
  for (let i = 0; i < 26; i += 1) {
    const bit = document.createElement('i')
    bit.style.left = `${Math.random() * 100}%`
    bit.style.background = colors[i % colors.length]
    bit.style.animationDelay = `${Math.random() * 0.15}s`
    layer.append(bit)
  }
  document.body.append(layer)
  setTimeout(() => layer.remove(), 1500)
}
