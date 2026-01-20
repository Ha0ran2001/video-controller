;(() => {
  if (globalThis.__videoPluginMainWorldGuardInstalled) return
  globalThis.__videoPluginMainWorldGuardInstalled = true

  let enabled = false
  let lastUserGestureAt = 0
  let lastTrustedNavigation = {at: 0, url: ''}

  function hasAnyVideo() {
    try {
      return Boolean(document && document.querySelector && document.querySelector('video'))
    } catch {
      return false
    }
  }

  function isBlockingActive() {
    return enabled && hasAnyVideo()
  }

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
      e.composedPath && typeof e.composedPath === 'function' ? e.composedPath() : []
    const nodes = Array.isArray(path) && path.length ? path : [e.target].filter(Boolean)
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

  function findAnchorTargetBlankFromEvent(e) {
    if (!e) return null
    const path =
      e.composedPath && typeof e.composedPath === 'function' ? e.composedPath() : []
    const nodes = Array.isArray(path) && path.length ? path : [e.target].filter(Boolean)
    for (const node of nodes) {
      if (!node || node.nodeType !== 1) continue
      const tag = String(node.tagName || '').toLowerCase()
      if (tag === 'a' || tag === 'area') {
        const target = String(node.target || '').toLowerCase()
        if (target === '_blank') return node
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
    if (!isBlockingActive()) return false
    const dest = normalizeUrl(url)
    if (!dest) return false
    const now = Date.now()
    if (now - lastUserGestureAt > 1500) return false
    if (sameOrigin(dest, location.href)) return false
    if (now - lastTrustedNavigation.at <= 1500 && urlsEqual(dest, lastTrustedNavigation.url))
      return false
    return true
  }

  function wrapMethod(obj, key, wrapper) {
    try {
      const original = obj && obj[key]
      if (typeof original !== 'function') return
      obj[key] = wrapper(original)
    } catch {}
  }

  wrapMethod(globalThis, 'open', original => {
    return function (...args) {
      if (isBlockingActive()) return null
      return original.apply(this, args)
    }
  })

  try {
    const proto = globalThis.Location && Location.prototype
    wrapMethod(proto, 'assign', original => {
      return function (url) {
        if (shouldBlockNavigationTo(url)) return
        return original.call(this, url)
      }
    })
    wrapMethod(proto, 'replace', original => {
      return function (url) {
        if (shouldBlockNavigationTo(url)) return
        return original.call(this, url)
      }
    })
  } catch {}

  try {
    const aProto = globalThis.HTMLAnchorElement && HTMLAnchorElement.prototype
    wrapMethod(aProto, 'click', original => {
      return function (...args) {
        if (
          isBlockingActive() &&
          String(this && this.target).toLowerCase() === '_blank'
        )
          return
        return original.apply(this, args)
      }
    })
    const areaProto = globalThis.HTMLAreaElement && HTMLAreaElement.prototype
    wrapMethod(areaProto, 'click', original => {
      return function (...args) {
        if (
          isBlockingActive() &&
          String(this && this.target).toLowerCase() === '_blank'
        )
          return
        return original.apply(this, args)
      }
    })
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
      if (!isBlockingActive()) return
      const a = findAnchorTargetBlankFromEvent(e)
      if (!a) return
      try {
        e.preventDefault()
        e.stopImmediatePropagation()
      } catch {}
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
      const action = form && (form.action || (form.getAttribute && form.getAttribute('action')))
      if (action) markTrustedNavigation(action)
    },
    true,
  )

  globalThis.addEventListener(
    'message',
    e => {
      const data = e && e.data
      if (!data || data.source !== 'video-plugin') return
      if (data.type === 'SET_GUARD_ENABLED') enabled = Boolean(data.enabled)
    },
    false,
  )
})()
