import React, { useEffect, useState } from 'react'
import {
  Reality,
  SceneGraph,
  BoxEntity,
  UnlitMaterial,
  useSpatialReady,
} from '@webspatial/react-sdk'
import { isPicoVolumeDebugEnabled } from '../library/picoVolumeDebug.js'
import { detectPicoWebRuntime, isPicoWebAppRuntime } from '../library/picoWebAppRuntime.js'

/**
 * Visible depth cue inside the Start Scene volume: an amber Reality box
 * floating in front of the back-face HTML page. Mount only when volume debug
 * is enabled (default ON in Pico Web App). No enable-xr / jsxImportSource.
 */
export default function PicoVolumeDepthProbe() {
  const spatialReady = useSpatialReady()
  const [enabled, setEnabled] = useState(false)

  useEffect(() => {
    const runtime = detectPicoWebRuntime()
    setEnabled(isPicoWebAppRuntime(runtime) && isPicoVolumeDebugEnabled({ runtime }))
  }, [])

  if (!enabled || !spatialReady) return null

  return (
    <div
      className="pico-volume-depth-probe"
      data-testid="pico-volume-depth-probe"
      aria-hidden="true"
      style={{
        position: 'fixed',
        left: 12,
        bottom: 12,
        width: 160,
        height: 120,
        zIndex: 9998,
        pointerEvents: 'none',
        opacity: 0.95,
      }}
    >
      <Reality style={{ width: '100%', height: '100%' }}>
        <SceneGraph>
          <UnlitMaterial id="pico-vol-dbg-mat" color="#ff9100" />
          <BoxEntity
            id="pico-vol-dbg-box"
            width={0.12}
            height={0.12}
            depth={0.12}
            materials={['pico-vol-dbg-mat']}
            position={{ x: 0, y: 0.08, z: 0.18 }}
          />
        </SceneGraph>
      </Reality>
    </div>
  )
}
