function $(id) {
  return document.getElementById(id)
}

// Debounce helper
function debounce(func, wait) {
  let timeout
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout)
      func(...args)
    }
    clearTimeout(timeout)
    timeout = setTimeout(later, wait)
  }
}

// Show status message
function showStatus(msg, type = 'success') {
  const el = $('statusMsg')
  el.textContent = msg
  el.className = `status-msg show ${type}`
  setTimeout(() => {
    el.classList.remove('show')
  }, 2000)
}

// Show/Hide error
function toggleError(id, show, msg = '') {
  const el = $(`error-${id}`)
  if (show) {
    el.textContent = msg
    el.classList.add('show')
  } else {
    el.classList.remove('show')
  }
}

async function send(type, extra) {
  return await chrome.runtime.sendMessage({type, ...extra})
}

// Defaults for validation (should match background.js)
const CONSTRAINTS = {
  seekStepSeconds: {min: 1, max: 60, step: 0.1},
  rateStep: {min: 0.1, max: 1.0, step: 0.05},
  volumeStep: {min: 1, max: 20, step: 1}, // UI values (1-20)
}

async function load() {
  const res = await send('GET_SETTINGS', {})
  const s = (res && res.settings) || {}

  // Set values
  if (s.seekStepSeconds !== undefined)
    $('seekStepSeconds').value = s.seekStepSeconds
  if (s.rateStep !== undefined) $('rateStep').value = s.rateStep

  // Volume: Storage (0.01-0.2) -> UI (1-20)
  if (s.volumeStep !== undefined) {
    $('volumeStep').value = Math.round(s.volumeStep * 100)
  }
}

async function save() {
  // Validate inputs
  const seekInput = $('seekStepSeconds')
  const rateInput = $('rateStep')
  const volumeInput = $('volumeStep')

  let isValid = true

  // Validate Seek
  const seekVal = parseFloat(seekInput.value)
  if (
    isNaN(seekVal) ||
    seekVal < CONSTRAINTS.seekStepSeconds.min ||
    seekVal > CONSTRAINTS.seekStepSeconds.max
  ) {
    toggleError(
      'seekStepSeconds',
      true,
      `请输入 ${CONSTRAINTS.seekStepSeconds.min}-${CONSTRAINTS.seekStepSeconds.max} 之间的数值`,
    )
    isValid = false
  } else {
    toggleError('seekStepSeconds', false)
  }

  // Validate Rate
  const rateVal = parseFloat(rateInput.value)
  if (
    isNaN(rateVal) ||
    rateVal < CONSTRAINTS.rateStep.min ||
    rateVal > CONSTRAINTS.rateStep.max
  ) {
    toggleError(
      'rateStep',
      true,
      `请输入 ${CONSTRAINTS.rateStep.min}-${CONSTRAINTS.rateStep.max} 之间的数值`,
    )
    isValid = false
  } else {
    toggleError('rateStep', false)
  }

  // Validate Volume
  const volVal = parseInt(volumeInput.value, 10)
  if (
    isNaN(volVal) ||
    volVal < CONSTRAINTS.volumeStep.min ||
    volVal > CONSTRAINTS.volumeStep.max
  ) {
    toggleError(
      'volumeStep',
      true,
      `请输入 ${CONSTRAINTS.volumeStep.min}-${CONSTRAINTS.volumeStep.max} 之间的整数`,
    )
    isValid = false
  } else {
    toggleError('volumeStep', false)
  }

  if (!isValid) return

  const next = {
    seekStepSeconds: seekVal,
    rateStep: rateVal,
    // Keep existing min/max rates as we don't edit them
    minRate: 0.25,
    maxRate: 4,
    // Volume: UI (1-20) -> Storage (0.01-0.2)
    volumeStep: volVal / 100,
  }

  await send('SET_SETTINGS', {settings: next})
  showStatus('设置已保存')
}

// Debounced save for real-time updates
const debouncedSave = debounce(save, 500)

async function resetDefaults() {
  // Sending empty settings object to trigger default merge in background.js
  // But wait, background.js merges: {...defaultSettings, ...(msg.settings || {})}
  // If we send {}, we get defaults. Perfect.
  const res = await send('SET_SETTINGS', {settings: {}})
  if (res && res.ok) {
    await load() // Reload UI with new values
    showStatus('已恢复默认设置')
    // Clear errors
    toggleError('seekStepSeconds', false)
    toggleError('rateStep', false)
    toggleError('volumeStep', false)
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await load()

  // Attach listeners
  const inputs = ['seekStepSeconds', 'rateStep', 'volumeStep']
  inputs.forEach(id => {
    $(id).addEventListener('input', debouncedSave)
  })

  $('resetBtn').addEventListener('click', resetDefaults)
})
