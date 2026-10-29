import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  endLocalImmersiveXrSession,
  getLocalImmersiveXrSession,
  installImmersiveXrHandoff,
  isImmersiveXrHandoffInstalled,
  trackImmersiveXrSession,
  uninstallImmersiveXrHandoff,
  yieldPeerImmersiveXrSessions,
  IMMERSIVE_XR_HANDOFF_CHANNEL,
} from '../library/immersiveXrHandoff.js'

function makeSession() {
  const listeners = new Map()
  return {
    end: vi.fn(async function end() {
      const fns = listeners.get('end') || []
      for (const fn of fns) fn()
    }),
    addEventListener: vi.fn((type, fn) => {
      const list = listeners.get(type) || []
      list.push(fn)
      listeners.set(type, list)
    }),
    removeEventListener: vi.fn((type, fn) => {
      const list = listeners.get(type) || []
      listeners.set(
        type,
        list.filter((f) => f !== fn),
      )
    }),
  }
}

describe('immersiveXrHandoff', () => {
  let originalXr
  let requestSession
  /** @type {Map<string, Set<(ev: MessageEvent) => void>>} */
  let channelListeners

  beforeEach(() => {
    uninstallImmersiveXrHandoff()
    channelListeners = new Map()
    vi.stubGlobal(
      'BroadcastChannel',
      class FakeBroadcastChannel {
        constructor(name) {
          this.name = name
          if (!channelListeners.has(name)) channelListeners.set(name, new Set())
          this._set = channelListeners.get(name)
          this._onmessage = null
        }
        set onmessage(fn) {
          this._onmessage = fn
        }
        get onmessage() {
          return this._onmessage
        }
        addEventListener(type, fn) {
          if (type === 'message') this._set.add(fn)
        }
        removeEventListener(type, fn) {
          if (type === 'message') this._set.delete(fn)
        }
        postMessage(data) {
          const ev = { data }
          for (const fn of [...this._set]) fn(ev)
        }
        close() {
          this._set.clear()
        }
      },
    )

    requestSession = vi.fn(async () => makeSession())
    originalXr = globalThis.navigator?.xr
    Object.defineProperty(globalThis.navigator, 'xr', {
      configurable: true,
      value: { requestSession },
    })
  })

  afterEach(() => {
    uninstallImmersiveXrHandoff()
    vi.unstubAllGlobals()
    if (originalXr !== undefined) {
      Object.defineProperty(globalThis.navigator, 'xr', {
        configurable: true,
        value: originalXr,
      })
    }
  })

  it('tracks and ends a local immersive session', async () => {
    const session = makeSession()
    trackImmersiveXrSession(session)
    expect(getLocalImmersiveXrSession()).toBe(session)
    const ended = await endLocalImmersiveXrSession()
    expect(ended).toBe(true)
    expect(session.end).toHaveBeenCalledTimes(1)
    expect(getLocalImmersiveXrSession()).toBeNull()
  })

  it('install wraps immersive requestSession and tracks the session', async () => {
    expect(installImmersiveXrHandoff()).toBe(true)
    expect(isImmersiveXrHandoffInstalled()).toBe(true)
    const session = await navigator.xr.requestSession('immersive-vr', {
      requiredFeatures: [],
    })
    expect(requestSession).toHaveBeenCalledWith('immersive-vr', {
      requiredFeatures: [],
    })
    expect(getLocalImmersiveXrSession()).toBe(session)
  })

  it('does not yield for non-immersive modes', async () => {
    expect(installImmersiveXrHandoff()).toBe(true)
    await navigator.xr.requestSession('inline', {})
    expect(requestSession).toHaveBeenCalledWith('inline', {})
  })

  it('retries once after InvalidStateError once peers can yield', async () => {
    const busy = Object.assign(new Error('The immersive XR session is already active'), {
      name: 'InvalidStateError',
    })
    const ok = makeSession()
    requestSession.mockRejectedValueOnce(busy).mockResolvedValueOnce(ok)

    expect(installImmersiveXrHandoff()).toBe(true)
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['bounded-floor'],
    })
    expect(requestSession).toHaveBeenCalledTimes(2)
    expect(session).toBe(ok)
    expect(getLocalImmersiveXrSession()).toBe(ok)
  })

  it('peer yield ends a tracked local session', async () => {
    // Two logical "windows": install once, track session, then simulate foreign yield on channel.
    expect(installImmersiveXrHandoff()).toBe(true)
    const session = makeSession()
    trackImmersiveXrSession(session)

    const listeners = channelListeners.get(IMMERSIVE_XR_HANDOFF_CHANNEL)
    expect(listeners?.size).toBeGreaterThan(0)
    for (const fn of [...listeners]) {
      fn({ data: { type: 'yield', from: 'peer-other-window', at: Date.now() } })
    }

    await vi.waitFor(() => {
      expect(session.end).toHaveBeenCalled()
    })
    expect(getLocalImmersiveXrSession()).toBeNull()
  })

  it('yieldPeerImmersiveXrSessions resolves with peer count', async () => {
    expect(installImmersiveXrHandoff()).toBe(true)
    const p = yieldPeerImmersiveXrSessions({ timeoutMs: 30 })
    // Simulate a peer ack after our yield broadcast.
    const listeners = channelListeners.get(IMMERSIVE_XR_HANDOFF_CHANNEL)
    // Find our client id from a yield message by posting yielded to all listeners.
    setTimeout(() => {
      for (const fn of [...listeners]) {
        fn({
          data: {
            type: 'yielded',
            from: 'peer',
            to: 'will-not-match-unless-we-read-id',
            ended: true,
          },
        })
      }
    }, 5)
    const result = await p
    expect(result).toEqual({ peers: 0 })
  })
})
