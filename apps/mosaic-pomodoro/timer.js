const sdk = window.awh
const $ = selector => document.querySelector(selector)
const phases = { focus: '专注', short: '短休息', long: '长休息' }
const focusMinutes = 25
const defaults = { cycles: 4, short: 5, long: 15 }
const validSettings = p => Number.isSafeInteger(p?.cycles) && p.cycles > 0 &&
  [p.short, p.long].every(n => Number.isInteger(n) && n > 0 && n <= 1440)
const day = new Intl.DateTimeFormat('sv-SE').format
const state = {
  phase: 'focus', end: 0, remaining: focusMinutes * 60000, total: focusMinutes * 60000,
  date: day(Date.now()), count: 0, round: 0, pomodoro: defaults,
}
const minutes = phase => phase === 'focus' ? focusMinutes : state.pomodoro[phase]
const nextBreak = () => state.round + 1 >= state.pomodoro.cycles ? 'long' : 'short'
const left = now => state.end ? Math.max(0, state.end - now) : state.remaining
const status = () => state.end ? 'running' : state.remaining < state.total ? 'paused' : 'idle'
let confirming = false

$('#app').innerHTML = `
  <header>
    <h1>番茄时钟</h1>
    <div>今日专注 <strong id="count"></strong> 轮 <span>·</span> <strong id="minutes"></strong> 分钟</div>
  </header>
  <main>
    <section class="dial" aria-label="番茄计时">
      <svg viewBox="0 0 360 360" aria-hidden="true">
        <circle cx="180" cy="180" r="174" pathLength="100"/>
        <circle id="arc" cx="180" cy="180" r="174" pathLength="100" transform="rotate(-90 180 180)"/>
        ${Array.from({ length: 60 }, (_, i) => `<path d="M180 19v${i % 5 ? 5 : 11}" transform="rotate(${i * 6} 180 180)"/>`).join('')}
      </svg>
      <div class="tomato" aria-hidden="true"></div>
      <div id="clock" role="timer"></div>
      <div id="phase" aria-live="polite"></div>
    </section>
    <div id="next"></div>
    <div class="controls">
      <button id="toggle"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path/></svg><span></span></button>
      <button id="reset">重置</button>
    </div>
    <button id="skip" hidden>跳过休息</button>
    <div role="alert"></div>
  </main>`

function drawClock(now) {
  const ms = left(now)
  const seconds = Math.ceil(ms / 1000)
  const text = [Math.floor(seconds / 60), seconds % 60].map(x => String(x).padStart(2, '0')).join(':')
  if ($('#clock').textContent !== text) {
    $('#clock').textContent = text
    $('#arc').style.strokeDashoffset = 100 * (1 - ms / state.total)
  }
}

function render(now) {
  const mode = status()
  const focus = state.phase === 'focus'
  const label = phases[state.phase] + ({ idle: '', running: '中', paused: '已暂停' })[mode]
  const next = focus ? nextBreak() : 'focus'
  const detail = `接下来 · ${phases[next]} ${minutes(next)} 分钟`
  $('#app').classList.toggle('rest', !focus)
  $('#count').textContent = state.count
  $('#minutes').textContent = state.count * focusMinutes
  $('#phase').textContent = focus ? `${label} · 第 ${state.round + 1}/${state.pomodoro.cycles} 轮` : label
  $('#next').textContent = confirming ? '重置本轮计时？' : detail
  $('#toggle span').textContent = confirming ? '确认重置' : { idle: '开始' + phases[state.phase], running: '暂停', paused: '继续' }[mode]
  $('#toggle svg').style.display = confirming ? 'none' : ''
  $('#toggle path').setAttribute('d', state.end ? 'M3 2h4v14H3zM11 2h4v14h-4z' : 'M4 2v14l12-7z')
  $('#reset').textContent = confirming ? '取消' : '重置'
  $('#reset').disabled = mode === 'idle'
  $('#skip').hidden = focus || confirming
  drawClock(now)
  sdk.request('countdown', { label, detail, status: mode, remaining: left(now), end: state.end, pomodoro: state.pomodoro })
}

function chime() {
  const audio = new AudioContext()
  const tone = audio.createOscillator()
  const volume = audio.createGain()
  const t = audio.currentTime
  tone.frequency.setValueAtTime(660, t)
  tone.frequency.setValueAtTime(880, t + .18)
  volume.gain.setValueAtTime(0, t)
  volume.gain.linearRampToValueAtTime(.08, t + .02)
  volume.gain.exponentialRampToValueAtTime(.0001, t + 1.2)
  tone.connect(volume).connect(audio.destination)
  tone.onended = () => audio.close()
  tone.start(t)
  tone.stop(t + 1.2)
}

function reset(phase) {
  state.phase = phase
  state.end = 0
  state.total = state.remaining = minutes(phase) * 60000
}

// 以原定结束时间衔接休息，电脑睡眠或关闭应用不会额外累计专注轮次。
function update(action = 'tick', settings) {
  const now = Date.now()
  let changed = false
  const notify = action === 'tick' && state.end && now >= state.end && now - state.end < 5000
  if (state.end && now >= state.end) {
    if (state.phase === 'focus') {
      const finished = state.end
      state.count = state.date === day(finished) ? state.count + 1 : 1
      state.date = day(finished)
      const rest = nextBreak()
      state.round = rest === 'long' ? 0 : state.round + 1
      reset(rest)
      state.end = finished + state.remaining
    }
    if (now >= state.end) reset('focus')
    confirming = false
    changed = true
    action = 'tick'
  }
  if (state.date !== day(now)) {
    state.date = day(now)
    state.count = 0
    changed = true
  }
  if (settings) {
    state.pomodoro = settings
    state.round = Math.min(state.round, settings.cycles - 1)
    changed = true
  }
  if (action !== 'tick') {
    confirming = action === 'confirm'
    if (action === 'start' && !state.end) state.end = now + state.remaining
    if (action === 'pause' && state.end) {
      state.remaining = left(now)
      state.end = 0
    }
    if (action === 'reset') reset(state.phase)
    if (action === 'skip' && state.phase !== 'focus') reset('focus')
    if (['start', 'pause', 'reset', 'skip'].includes(action)) changed = true
  }
  if (changed || action !== 'tick') render(now)
  else if (state.end) drawClock(now)
  if (changed) {
    sdk.save({ ...state }).then(() => { $('[role=alert]').textContent = '' })
      .catch(() => { $('[role=alert]').textContent = '进度保存失败，请检查工作空间。' })
  }
  if (notify) chime()
}

try {
  const saved = await sdk.read()
  const pomodoro = validSettings(saved?.pomodoro) ? saved.pomodoro : defaults
  const total = saved?.total ?? (saved?.phase === 'focus' ? focusMinutes : pomodoro[saved?.phase]) * 60000
  if (saved && Object.hasOwn(phases, saved.phase) && Number.isSafeInteger(saved.end) && saved.end >= 0 &&
      Number.isInteger(total) && total > 0 && total <= 86400000 &&
      Number.isInteger(saved.remaining) && saved.remaining > 0 && saved.remaining <= total &&
      Number.isInteger(saved.count) && saved.count >= 0) {
    const round = Number.isInteger(saved.round) && saved.round >= 0 && saved.round < pomodoro.cycles
      ? saved.round : saved.count % pomodoro.cycles
    Object.assign(state, saved, { pomodoro, total, round })
  }
} catch {
  $('[role=alert]').textContent = '无法读取上次进度。'
}
$('#toggle').onclick = () => update(confirming ? 'reset' : state.end ? 'pause' : 'start')
$('#reset').onclick = () => update(confirming ? 'cancel' : 'confirm')
$('#skip').onclick = () => update('skip')
sdk.listen(({ type, payload }) => {
  if (type === 'pomodoro' && validSettings(payload)) update('tick', payload)
  if (type === 'countdown' && ['sync', 'start', 'pause', 'reset'].includes(payload)) update(payload)
})
update('sync')
sdk.ready()
setInterval(update, 250)
