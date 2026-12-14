export function createAudio() {
  let ctx

  function ensure() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return null
    ctx = ctx || new AudioCtx()
    if (ctx.state === 'suspended') ctx.resume()
    return ctx
  }

  function beep(freq, when, duration, volume = 0.04) {
    if (!ctx) return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(volume, when)
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start(when)
    osc.stop(when + duration)
  }

  return {
    unlock: ensure,
    tick() {
      const audio = ensure()
      if (!audio) return
      beep(680, audio.currentTime, 0.07, 0.03)
    },
    go() {
      const audio = ensure()
      if (!audio) return
      beep(520, audio.currentTime, 0.09, 0.04)
      beep(780, audio.currentTime + 0.1, 0.14, 0.04)
    },
    ok() {
      const audio = ensure()
      if (!audio) return
      beep(523, audio.currentTime, 0.09)
      beep(659, audio.currentTime + 0.09, 0.09)
      beep(784, audio.currentTime + 0.18, 0.16)
    },
    bad() {
      const audio = ensure()
      if (!audio) return
      beep(240, audio.currentTime, 0.12, 0.03)
      beep(180, audio.currentTime + 0.1, 0.18, 0.03)
    },
    lock() {
      const audio = ensure()
      if (!audio) return
      beep(490, audio.currentTime, 0.06, 0.03)
    },
  }
}
