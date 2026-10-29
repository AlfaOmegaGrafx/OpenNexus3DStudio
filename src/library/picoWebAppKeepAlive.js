/**
 * Keep Pico Web App / Browser pages alive across brief headset-off sleeps.
 * OS can still kill the process on deep sleep — this reduces unload from
 * display-off / visibility churn (wake lock + visibility re-arm).
 */
import { detectPicoWebRuntime, shouldEnablePicoRemoteLog } from './picoWebAppRuntime.js'

/** @type {WakeLockSentinel|null} */
let wakeLock = null
let installed = false

async function requestScreenWakeLock() {
  if (typeof navigator === 'undefined' || !navigator.wakeLock?.request) return null
  try {
    wakeLock = await navigator.wakeLock.request('screen')
    wakeLock.addEventListener('release', () => {
      wakeLock = null
    })
    return wakeLock
  } catch (err) {
    if (typeof console !== 'undefined' && console.info) {
      console.info('[pico-webapp] wake lock unavailable', err?.message || err)
    }
    return null
  }
}

function onVisibilityChange() {
  if (typeof document === 'undefined') return
  if (document.visibilityState === 'visible') {
    void requestScreenWakeLock()
  }
}

/**
 * @param {{ runtime?: ReturnType<typeof detectPicoWebRuntime> }} [options]
 */
export function installPicoWebAppKeepAlive(options = {}) {
  if (installed || typeof window === 'undefined') return () => {}
  const runtime = options.runtime || detectPicoWebRuntime()
  const kind = runtime?.webRuntime
  if (kind !== 'webapp' && kind !== 'browser' && !shouldEnablePicoRemoteLog(runtime)) {
    return () => {}
  }
  installed = true
  void requestScreenWakeLock()
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pageshow', onVisibilityChange)
  // Soft keep-alive ping so Vite/SW/proxy see activity while halo is off briefly.
  const beat = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return
    try {
      fetch('/app.webmanifest', { method: 'HEAD', cache: 'no-store' }).catch(() => {})
    } catch {
      /* ignore */
    }
  }, 25000)

  if (typeof console !== 'undefined' && console.info) {
    console.info('[pico-webapp] keep-alive armed', { webRuntime: kind })
  }

  return () => {
    installed = false
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pageshow', onVisibilityChange)
    window.clearInterval(beat)
    try {
      wakeLock?.release?.()
    } catch {
      /* ignore */
    }
    wakeLock = null
  }
}
