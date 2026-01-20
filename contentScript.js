function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function isVisible(el) {
  if (!el) return false
  const rect = el.getBoundingClientRect()
  if (!rect || rect.width <= 1 || rect.height <= 1) return false
  const style = getComputedStyle(el)
  if (!style) return false
  if (style.display === 'none') return false
  if (style.visibility === 'hidden') return false
  if (Number(style.opacity) === 0) return false
  return (
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < innerHeight &&
    rect.left < innerWidth
  )
}

function areaOf(el) {
  const rect = el.getBoundingClientRect()
  return Math.max(0, rect.width) * Math.max(0, rect.height)
}

function listVideos() {
  return Array.from(document.querySelectorAll('video'))
}

function pickTargetVideo(state) {
  const videos = listVideos()
  if (!videos.length) return {video: null, area: 0}

  const visible = videos.filter(isVisible)
  const pool = visible.length ? visible : videos

  const playing = pool.filter(v => !v.paused && !v.ended)
  const candidates = playing.length ? playing : pool

  if (state && Number.isInteger(state.manualIndex) && pool.length) {
    const idx = ((state.manualIndex % pool.length) + pool.length) % pool.length
    const v = pool[idx]
    return {video: v, area: areaOf(v)}
  }

  let best = candidates[0]
  let bestArea = areaOf(best)
  for (const v of candidates.slice(1)) {
    const a = areaOf(v)
    if (a > bestArea) {
      best = v
      bestArea = a
    }
  }
  return {video: best, area: bestArea}
}

function makeStatus(video, area) {
  if (!video) return {hasVideo: false, area: 0, isPlaying: false}
  const duration = Number.isFinite(video.duration) ? video.duration : null
  const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0
  const rate = Number.isFinite(video.playbackRate) ? video.playbackRate : 1
  const volume = Number.isFinite(video.volume) ? video.volume : 1
  return {
    hasVideo: true,
    area: area || 0,
    isPlaying: !video.paused && !video.ended,
    duration,
    currentTime,
    rate,
    volume,
    muted: Boolean(video.muted),
  }
}

const navigationGuard = (() => {
  let enabled = false
  let initialized = false
  let lastUserGestureAt = 0
  let lastTrustedNavigation = {at: 0, url: ''}

  function normalizeUrl(url) {
    try {
      return new URL(String(url), location.href).href
    } catch {
      return null
    }
  }

  function sameOrigin(urlA, urlB) {
    try {
      return new URL(urlA).origin === new URL(urlB).origin
    } catch {
      return false
    }
  }

  function urlsEqual(a, b) {
    const na = normalizeUrl(a)
    const nb = normalizeUrl(b)
    if (!na || !nb) return false
    return na === nb
  }

  function getClickableLinkFromEvent(e) {
    if (!e) return null
    const path =
      e.composedPath && typeof e.composedPath === 'function'
        ? e.composedPath()
        : []
    const nodes =
      Array.isArray(path) && path.length ? path : [e.target].filter(Boolean)
    for (const node of nodes) {
      if (!node || node.nodeType !== 1) continue
      const tag = String(node.tagName || '').toLowerCase()
      if (tag === 'a' || tag === 'area') {
        const href = node.href || node.getAttribute('href')
        if (href) return String(href)
      }
    }
    return null
  }

  function markUserGesture() {
    lastUserGestureAt = Date.now()
  }

  function markTrustedNavigation(url) {
    const u = normalizeUrl(url)
    if (!u) return
    lastTrustedNavigation = {at: Date.now(), url: u}
  }

  function shouldBlockNavigationTo(url) {
    if (!enabled) return false
    const dest = normalizeUrl(url)
    if (!dest) return false
    const now = Date.now()
    if (now - lastUserGestureAt > 1500) return false
    if (sameOrigin(dest, location.href)) return false
    if (
      now - lastTrustedNavigation.at <= 1500 &&
      urlsEqual(dest, lastTrustedNavigation.url)
    )
      return false
    return true
  }

  function init() {
    if (initialized) return
    initialized = true

    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      const originalOpen = window.open.bind(window)
      window.open = function (...args) {
        if (!enabled) return originalOpen(...args)
        return null
      }
    }

    try {
      const proto = globalThis.Location && Location.prototype
      if (proto && typeof proto.assign === 'function') {
        const originalAssign = proto.assign
        proto.assign = function (url) {
          if (shouldBlockNavigationTo(url)) return
          return originalAssign.call(this, url)
        }
      }
      if (proto && typeof proto.replace === 'function') {
        const originalReplace = proto.replace
        proto.replace = function (url) {
          if (shouldBlockNavigationTo(url)) return
          return originalReplace.call(this, url)
        }
      }
    } catch {}

    document.addEventListener(
      'pointerdown',
      e => {
        if (e && e.isTrusted) markUserGesture()
      },
      true,
    )

    document.addEventListener(
      'click',
      e => {
        if (!e || !e.isTrusted) return
        markUserGesture()
        const href = getClickableLinkFromEvent(e)
        if (href) markTrustedNavigation(href)
      },
      true,
    )

    document.addEventListener(
      'submit',
      e => {
        if (!e || !e.isTrusted) return
        markUserGesture()
        const form = e.target
        const action =
          form &&
          (form.action || (form.getAttribute && form.getAttribute('action')))
        if (action) markTrustedNavigation(action)
      },
      true,
    )
  }

  function setEnabled(value) {
    enabled = Boolean(value)
  }

  return {init, setEnabled}
})()

function broadcastGuardEnabled(enabled) {
  try {
    globalThis.postMessage(
      {
        source: 'video-plugin',
        type: 'SET_GUARD_ENABLED',
        enabled: Boolean(enabled),
      },
      '*',
    )
  } catch {}
}

function tryDomInjectMainWorldGuard() {
  try {
    if (
      !chrome ||
      !chrome.runtime ||
      typeof chrome.runtime.getURL !== 'function'
    )
      return
    const url = chrome.runtime.getURL('mainWorldGuard.js')
    const root = document.documentElement || document.head
    if (!root) return
    const script = document.createElement('script')
    script.src = url
    script.async = false
    script.addEventListener('load', () => {
      try {
        script.remove()
      } catch {}
    })
    script.addEventListener('error', () => {
      try {
        script.remove()
      } catch {}
    })
    root.appendChild(script)
  } catch {}
}

const state = {
  manualIndex: null,
}

function isEditableElement(el) {
  if (!el) return false
  const tag = String(el.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if (el.isContentEditable) return true
  return false
}

function shouldHandleKeydown(e) {
  if (!e) return false
  if (e.defaultPrevented) return false
  if (e.repeat) return false
  if (e.ctrlKey || e.altKey || e.metaKey) return false
  const target = e.target || document.activeElement
  if (isEditableElement(target)) return false
  if (e.composedPath && typeof e.composedPath === 'function') {
    const path = e.composedPath()
    for (const node of path) {
      if (node && node.nodeType === 1 && isEditableElement(node)) return false
    }
  }
  return true
}

function keyToAction(key) {
  switch (key) {
    case 'a':
      return {action: 'SEEK', payload: {direction: -1}}
    case 'd':
      return {action: 'SEEK', payload: {direction: 1}}
    case 's':
      return {action: 'RATE_DELTA', payload: {direction: -1}}
    case 'w':
      return {action: 'RATE_DELTA', payload: {direction: 1}}
    case 'q':
      return {action: 'VOLUME_DELTA', payload: {direction: -1}}
    case 'e':
      return {action: 'VOLUME_DELTA', payload: {direction: 1}}
    case 'm':
      return {action: 'MUTE_TOGGLE', payload: {}}
    case 't':
      return {action: 'MARK_ADD', payload: {}}
    case 'z':
      return {action: 'MARK_JUMP_REL', payload: {direction: -1}}
    case 'x':
      return {action: 'MARK_JUMP_REL', payload: {direction: 1}}
    case 'c':
      return {action: 'VIDEO_CYCLE_TARGET', payload: {}}
    default:
      return null
  }
}

async function sendActionToBackground(action, payload) {
  try {
    if (
      !chrome ||
      !chrome.runtime ||
      typeof chrome.runtime.sendMessage !== 'function'
    )
      return
    await chrome.runtime.sendMessage({type: 'DO_ACTION', action, payload})
  } catch {}
}

function handleKeydown(e) {
  if (!shouldHandleKeydown(e)) return
  const key = String(e.key || '').toLowerCase()
  const mapped = keyToAction(key)
  if (!mapped) return
  if (typeof e.preventDefault === 'function') e.preventDefault()
  if (typeof e.stopPropagation === 'function') e.stopPropagation()
  if (typeof e.stopImmediatePropagation === 'function')
    e.stopImmediatePropagation()
  sendActionToBackground(mapped.action, mapped.payload)
}

document.addEventListener('keydown', handleKeydown, true)

tryDomInjectMainWorldGuard()
navigationGuard.init()

async function loadNavigationGuardStateFromBackground() {
  try {
    if (
      !chrome ||
      !chrome.runtime ||
      typeof chrome.runtime.sendMessage !== 'function'
    )
      return
    const res = await chrome.runtime.sendMessage({type: 'GET_GUARD_STATE'})
    const enabled = Boolean(res && res.ok && res.enabled)
    navigationGuard.setEnabled(enabled)
    broadcastGuardEnabled(enabled)
  } catch {}
}

loadNavigationGuardStateFromBackground()

try {
  if (chrome && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return
      if (msg.type !== 'GUARD_SET') return
      const enabled = Boolean(msg.enabled)
      navigationGuard.setEnabled(enabled)
      broadcastGuardEnabled(enabled)
      if (typeof sendResponse === 'function') sendResponse({ok: true})
      return true
    })
  }
} catch {}

function performAction({action, payload, marks, settings}) {
  const {video, area} = pickTargetVideo(state)
  if (!video) return {ok: true, status: makeStatus(null, 0)}

  const s = settings || {}
  const seekStepSeconds =
    typeof s.seekStepSeconds === 'number' ? s.seekStepSeconds : 10
  const rateStep = typeof s.rateStep === 'number' ? s.rateStep : 0.25
  const volumeStep = typeof s.volumeStep === 'number' ? s.volumeStep : 0.05
  const minRate = typeof s.minRate === 'number' ? s.minRate : 0.25
  const maxRate = typeof s.maxRate === 'number' ? s.maxRate : 4

  let effect = null

  if (action === 'SEEK') {
    const dir =
      payload && typeof payload.direction === 'number' ? payload.direction : 1
    const delta = dir * seekStepSeconds
    const next = video.currentTime + delta
    const max = Number.isFinite(video.duration)
      ? video.duration
      : Math.max(next, video.currentTime)
    video.currentTime = clamp(next, 0, max)
  }

  if (action === 'RATE_DELTA') {
    const dir =
      payload && typeof payload.direction === 'number' ? payload.direction : 1
    const next = clamp(video.playbackRate + dir * rateStep, minRate, maxRate)
    video.playbackRate = next
  }

  if (action === 'RATE_SET') {
    const rate = payload && typeof payload.rate === 'number' ? payload.rate : 1
    video.playbackRate = clamp(rate, minRate, maxRate)
  }

  if (action === 'VOLUME_DELTA') {
    const dir =
      payload && typeof payload.direction === 'number' ? payload.direction : 1
    const next = clamp(video.volume + dir * volumeStep, 0, 1)
    video.volume = next
    if (next > 0) video.muted = false
  }

  if (action === 'VOLUME_SET') {
    const vol =
      payload && typeof payload.volume === 'number' ? payload.volume : 1
    const next = clamp(vol, 0, 1)
    video.volume = next
    if (next > 0) video.muted = false
  }

  if (action === 'MUTE_TOGGLE') {
    video.muted = !video.muted
  }

  if (action === 'MARK_ADD') {
    const title =
      payload && typeof payload.title === 'string' ? payload.title : ''
    effect = {type: 'ADD_MARK', time: video.currentTime, title}
  }

  if (action === 'MARK_JUMP_TO_TIME') {
    const t = payload && typeof payload.time === 'number' ? payload.time : null
    if (t !== null) {
      const max = Number.isFinite(video.duration)
        ? video.duration
        : Math.max(t, video.currentTime)
      video.currentTime = clamp(t, 0, max)
    }
  }

  if (action === 'MARK_JUMP_REL') {
    const dir =
      payload && typeof payload.direction === 'number' ? payload.direction : 1
    const list = Array.isArray(marks)
      ? marks.slice().sort((a, b) => a.time - b.time)
      : []
    const now = video.currentTime || 0
    if (list.length) {
      let target = null
      if (dir > 0) {
        target = list.find(m => m.time > now + 0.01) || list[0]
      } else {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i].time < now - 0.01) {
            target = list[i]
            break
          }
        }
        if (!target) target = list[list.length - 1]
      }
      if (target) {
        const max = Number.isFinite(video.duration)
          ? video.duration
          : Math.max(target.time, now)
        video.currentTime = clamp(target.time, 0, max)
      }
    }
  }

  if (action === 'VIDEO_CYCLE_TARGET') {
    const all = listVideos()
    const visible = all.filter(isVisible)
    const pool = visible.length ? visible : all
    if (pool.length) {
      if (!Number.isInteger(state.manualIndex)) state.manualIndex = 0
      else state.manualIndex = state.manualIndex + 1
    }
  }

  if (action === 'VIDEO_CLEAR_MANUAL_TARGET') {
    state.manualIndex = null
  }

  if (action === 'VIDEO_CYCLE_TARGET') {
    const next = pickTargetVideo(state)
    return {ok: true, status: makeStatus(next.video, next.area), effect}
  }

  return {ok: true, status: makeStatus(video, area), effect}
}

function getStatus({marks} = {}) {
  const {video, area} = pickTargetVideo(state)
  const status = makeStatus(video, area)
  return {ok: true, status, marks: Array.isArray(marks) ? marks : []}
}

globalThis.__videoPlugin = {performAction, getStatus}
