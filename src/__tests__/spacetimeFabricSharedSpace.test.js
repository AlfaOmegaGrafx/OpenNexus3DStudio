import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import {
  requestSpacetimeSharedSpaceImmerse,
  SPACETIME_SHARED_SPACE_IMMERSE_EVENT,
} from '../library/spacetimeFabricSharedSpace.js'

describe('spacetimeFabricSharedSpace', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      CustomEvent: class CustomEvent {
        constructor(type, init) {
          this.type = type
          this.detail = init?.detail
        }
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('dispatches Shared Space immerse event for Enter VR on Formal (walker-only path)', () => {
    requestSpacetimeSharedSpaceImmerse()
    expect(window.dispatchEvent).toHaveBeenCalled()
    const ev = window.dispatchEvent.mock.calls[0][0]
    expect(ev.type).toBe(SPACETIME_SHARED_SPACE_IMMERSE_EVENT)
  })

  it('does not export GLTFExporter / fabric-clone helpers (full-fabric path removed)', async () => {
    const mod = await import('../library/spacetimeFabricSharedSpace.js')
    expect(mod.buildSpacetimeSharedSpaceExportRoot).toBeUndefined()
    expect(mod.exportSpacetimeFabricGroupToGlbFile).toBeUndefined()
    expect(mod.SPACETIME_SHARED_SPACE_MAX_FABRIC_BYTES).toBeUndefined()
  })
})
