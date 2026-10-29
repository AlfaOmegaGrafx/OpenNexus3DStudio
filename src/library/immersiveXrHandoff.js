/**
 * Cross-window immersive WebXR handoff.
 *
 * Only one immersive-vr / immersive-ar session can own the headset. When Enter VR/AR
 * is clicked in another lab (sibling Formal window / another tab on the same origin),
 * peers end their session so the new requestSession can succeed.
 *
 * Installed once at boot by wrapping navigator.xr.requestSession — covers SceneManager
 * VR/AR buttons, Space-Time XR VR button, and any other same-origin immersive entry.
 */

export const IMMERSIVE_XR_HANDOFF_CHANNEL = 'opennexus-immersive-xr-handoff'

/** @type {ReadonlySet<string>} */
const IMMERSIVE_MODES = new Set(['immersive-vr', 'immersive-ar'])

const DEFAULT_YIELD_MS = 400
const RETRY_SETTLE_MS = 80

/** @type {string|null} */
let clientId = null
/** @type {BroadcastChannel|null} */
let channel = null
/** @type {XRSession|null} */
let localSession = null
/** @type {boolean} */
let installed = false
/** @type {((mode: XRSessionMode, init?: XRSessionInit) => Promise<XRSession>)|null} */
let originalRequestSession = null

export function immersiveXrHandoffClientId() {
  if (!clientId) {
    clientId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `xr-${crypto.randomUUID()}`
        : `xr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  }
  return clientId
}

export function getLocalImmersiveXrSession() {
  return localSession
}

/**
 * @param {XRSession|null|undefined} session
 */
export function trackImmersiveXrSession(session) {
  if (!session) return
  localSession = session
  const onEnd = () => {
    if (localSession === session) localSession = null
    try {
      session.removeEventListener('end', onEnd)
    } catch {
      /* ignore */
    }
  }
  try {
    session.addEventListener('end', onEnd)
  } catch {
    /* ignore */
  }
}

/**
 * @returns {Promise<boolean>} true if a session was ended
 */
export async function endLocalImmersiveXrSession() {
  const session = localSession
  if (!session) return false
  localSession = null
  try {
    await session.end()
    return true
  } catch {
    return false
  }
}

function ensureChannel() {
  if (channel) return channel
  if (typeof BroadcastChannel === 'undefined') return null
  try {
    channel = new BroadcastChannel(IMMERSIVE_XR_HANDOFF_CHANNEL)
  } catch {
    return null
  }
  channel.addEventListener('message', (ev) => {
    const data = ev?.data
    if (!data || data.type !== 'yield') return
    if (data.from === immersiveXrHandoffClientId()) return
    void endLocalImmersiveXrSession().then((ended) => {
      try {
        channel?.postMessage({
          type: 'yielded',
          from: immersiveXrHandoffClientId(),
          to: data.from,
          ended: Boolean(ended),
        })
      } catch {
        /* ignore */
      }
    })
  })
  return channel
}

/**
 * Ask other same-origin windows to end their immersive session.
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ peers: number }>}
 */
export function yieldPeerImmersiveXrSessions(options = {}) {
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs >= 0
      ? options.timeoutMs
      : DEFAULT_YIELD_MS
  const ch = ensureChannel()
  if (!ch) return Promise.resolve({ peers: 0 })

  const from = immersiveXrHandoffClientId()
  let peers = 0

  return new Promise((resolve) => {
    const onMsg = (ev) => {
      const data = ev?.data
      if (data?.type === 'yielded' && data.to === from) {
        peers += 1
      }
    }
    ch.addEventListener('message', onMsg)
    try {
      ch.postMessage({ type: 'yield', from, at: Date.now() })
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      try {
        ch.removeEventListener('message', onMsg)
      } catch {
        /* ignore */
      }
      resolve({ peers })
    }, timeoutMs)
  })
}

/**
 * Yield peers + end any local immersive session before a new requestSession.
 * @param {{ timeoutMs?: number }} [options]
 */
export async function prepareExclusiveImmersiveXrSession(options = {}) {
  const yieldPromise = yieldPeerImmersiveXrSessions(options)
  await endLocalImmersiveXrSession()
  await yieldPromise
}

function isImmersiveBusyError(err) {
  const name = String(err?.name || '')
  if (name === 'InvalidStateError') return true
  const msg = String(err?.message || err || '')
  return /already\s+(has\s+an?\s+)?active|immersive\s+session|session\s+already|not\s+available/i.test(
    msg,
  )
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Install once: wrap navigator.xr.requestSession so every immersive entry yields peers.
 * @returns {boolean}
 */
export function installImmersiveXrHandoff() {
  if (installed) return true
  if (
    typeof navigator === 'undefined' ||
    !navigator.xr ||
    typeof navigator.xr.requestSession !== 'function'
  ) {
    return false
  }

  installed = true
  ensureChannel()
  originalRequestSession = navigator.xr.requestSession.bind(navigator.xr)

  navigator.xr.requestSession = async function opennexusImmersiveXrRequestSession(
    mode,
    sessionInit,
  ) {
    if (!IMMERSIVE_MODES.has(mode)) {
      return originalRequestSession(mode, sessionInit)
    }

    // Fire yield early so peers can end while we clear local.
    const yieldPromise = yieldPeerImmersiveXrSessions()
    await endLocalImmersiveXrSession()

    try {
      const session = await originalRequestSession(mode, sessionInit)
      trackImmersiveXrSession(session)
      return session
    } catch (err) {
      if (!isImmersiveBusyError(err)) throw err
      // Peer still releasing the headset — wait for yield acks, then one retry.
      await yieldPromise
      await sleep(RETRY_SETTLE_MS)
      const session = await originalRequestSession(mode, sessionInit)
      trackImmersiveXrSession(session)
      return session
    }
  }

  return true
}

/** @returns {boolean} */
export function isImmersiveXrHandoffInstalled() {
  return installed
}

/** Test helper — restore original requestSession and close the channel. */
export function uninstallImmersiveXrHandoff() {
  if (originalRequestSession && typeof navigator !== 'undefined' && navigator.xr) {
    navigator.xr.requestSession = originalRequestSession
  }
  originalRequestSession = null
  installed = false
  localSession = null
  if (channel) {
    try {
      channel.close()
    } catch {
      /* ignore */
    }
    channel = null
  }
  clientId = null
}
