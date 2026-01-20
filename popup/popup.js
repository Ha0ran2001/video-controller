function pad2(n) {
  return String(n).padStart(2, '0')
}

function formatTime(sec) {
  if (!Number.isFinite(sec)) return '--:--'
  const s = Math.max(0, sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = Math.floor(s % 60)
  if (h > 0) return `${h}:${pad2(m)}:${pad2(r)}`
  return `${m}:${pad2(r)}`
}

async function send(type, extra) {
  return await chrome.runtime.sendMessage({type, ...extra})
}

function applySingleKeyHints() {
  const elementIdToKey = {
    seekBack: 'A',
    seekForward: 'D',
    speedDown: 'S',
    speedUp: 'W',
    volumeDown: 'Q',
    volumeUp: 'E',
    muteToggle: 'M',
    addMark: 'T',
    jumpPrev: 'Z',
    jumpNext: 'X',
    cycleTarget: 'C',
  }

  for (const [id, key] of Object.entries(elementIdToKey)) {
    const el = $(id)
    if (!el) continue
    const title = el.getAttribute('title') || ''
    if (title.includes('单键')) continue
    el.setAttribute(
      'title',
      title ? `${title}（单键：${key}）` : `单键：${key}`,
    )
  }
}

function $(id) {
  return document.getElementById(id)
}

function setHidden(el, hidden) {
  if (!el) return
  el.classList.toggle('hidden', hidden)
}

function renderStatus(status) {
  if (!status || !status.hasVideo) return
  $('rateValue').textContent = Number(status.rate || 1).toFixed(2)
  $('volumeValue').textContent = String(Math.round((status.volume || 0) * 100))
  $('muteToggle').textContent = status.muted ? '取消静音' : '静音'
}

function renderMarks(marks) {
  const root = $('marks')
  root.innerHTML = ''
  const list = Array.isArray(marks)
    ? marks.slice().sort((a, b) => a.time - b.time)
    : []

  if (list.length === 0) {
    const empty = document.createElement('div')
    empty.style.textAlign = 'center'
    empty.style.color = 'var(--text-secondary)'
    empty.style.fontSize = '12px'
    empty.style.padding = '12px'
    empty.textContent = '暂无标记'
    root.appendChild(empty)
    return
  }

  for (const m of list) {
    const row = document.createElement('div')
    row.className = 'mark-item'

    const time = document.createElement('div')
    time.className = 'mark-time'
    time.textContent = formatTime(m.time)

    const title = document.createElement('div')
    title.className = 'mark-title'
    title.textContent = m.title ? String(m.title) : '标记点'
    if (m.title) title.title = m.title

    const actions = document.createElement('div')
    actions.className = 'mark-actions'

    const jump = document.createElement('button')
    jump.className = 'btn-mark-action'
    jump.title = '跳转'
    jump.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>`
    jump.addEventListener('click', async () => {
      await send('DO_ACTION', {
        action: 'MARK_JUMP_TO_TIME',
        payload: {time: m.time},
      })
      await refresh()
    })

    const del = document.createElement('button')
    del.className = 'btn-mark-action delete'
    del.title = '删除'
    del.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`
    del.addEventListener('click', async () => {
      if (confirm('确定要删除这个标记吗？')) {
        await send('DELETE_MARK', {id: m.id})
        await refresh()
      }
    })

    actions.appendChild(jump)
    actions.appendChild(del)

    row.appendChild(time)
    row.appendChild(title)
    row.appendChild(actions)
    root.appendChild(row)
  }
}

let updatingGuardToggle = false

async function refreshGuard(hasVideo) {
  const card = $('guardCard')
  setHidden(card, !hasVideo)
  if (!hasVideo) return
  const res = await send('GET_GUARD_STATE', {})
  const enabled = Boolean(res && res.ok && res.enabled)
  const toggle = $('guardToggle')
  if (!toggle) return
  updatingGuardToggle = true
  toggle.checked = enabled
  updatingGuardToggle = false
}

async function refresh() {
  const res = await send('GET_STATUS', {})
  const empty = $('empty')
  const hasVideo = Boolean(res && res.ok && res.status && res.status.hasVideo)
  setHidden(empty, hasVideo)
  if (res && res.ok) {
    renderStatus(res.status)
    renderMarks(res.marks)
  }
  await refreshGuard(hasVideo)
}

async function doAction(action, payload) {
  await send('DO_ACTION', {action, payload})
  await refresh()
}

document.addEventListener('DOMContentLoaded', async () => {
  applySingleKeyHints()
  const guardToggle = $('guardToggle')
  if (guardToggle) {
    guardToggle.addEventListener('change', async e => {
      if (updatingGuardToggle) return
      const enabled = Boolean(e && e.target && e.target.checked)
      await send('SET_GUARD_STATE', {enabled})
    })
  }
  $('seekBack').addEventListener('click', () =>
    doAction('SEEK', {direction: -1}),
  )
  $('seekForward').addEventListener('click', () =>
    doAction('SEEK', {direction: 1}),
  )
  $('cycleTarget').addEventListener('click', () =>
    doAction('VIDEO_CYCLE_TARGET', {}),
  )
  $('openSettings').addEventListener('click', () => {
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage()
    } else {
      window.open(chrome.runtime.getURL('options/options.html'))
    }
  })
  $('speedDown').addEventListener('click', () =>
    doAction('RATE_DELTA', {direction: -1}),
  )
  $('speedUp').addEventListener('click', () =>
    doAction('RATE_DELTA', {direction: 1}),
  )
  $('volumeDown').addEventListener('click', () =>
    doAction('VOLUME_DELTA', {direction: -1}),
  )
  $('volumeUp').addEventListener('click', () =>
    doAction('VOLUME_DELTA', {direction: 1}),
  )
  $('muteToggle').addEventListener('click', () => doAction('MUTE_TOGGLE', {}))
  $('addMark').addEventListener('click', () => doAction('MARK_ADD', {}))
  $('jumpPrev').addEventListener('click', () =>
    doAction('MARK_JUMP_REL', {direction: -1}),
  )
  $('jumpNext').addEventListener('click', () =>
    doAction('MARK_JUMP_REL', {direction: 1}),
  )
  await refresh()
})
