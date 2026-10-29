/**
 * Space-Time XR → Pico Formal Shared Space.
 *
 * Evidence 2026-10-07 (Pico B3110 Formal): exporting the live fabric as one
 * Shared Space model (~202MB) OOM-killed the Web App. Full-fabric clone/export
 * is removed — fabric stays in WebGL; Enter VR fallback publishes the walker
 * avatar URL/File only.
 */

export const SPACETIME_SHARED_SPACE_IMMERSE_EVENT =
  'opennexus-spacetime-shared-space-immerse'

/**
 * Ask Space-Time XR (same window) to place the walker into Shared Space.
 * Used by the Enter VR button on Pico Formal when immersive-vr is unsupported.
 */
export function requestSpacetimeSharedSpaceImmerse() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(SPACETIME_SHARED_SPACE_IMMERSE_EVENT))
}
