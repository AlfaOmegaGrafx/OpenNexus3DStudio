import React, { useCallback } from 'react'
import { SpatialBoot } from '@webspatial/react-sdk'
import { registerPicoSpatialLabScenes } from '../library/picoLabWindows.js'

/**
 * WebSpatial SpatialBoot — enables spatial UI in PICO Web App Runtime.
 * Ordinary browsers skip the heavy path (SDK no-op).
 *
 * Do NOT set jsxImportSource to @webspatial/react-sdk: this repo uses
 * styled-components, which current WebSpatial SDK does not support.
 *
 * onReady: re-register named lab scenes once the spatial session exists so
 * initScene defaultSize is live (boot-time register alone is too early).
 */
export default function PicoSpatialRoot({ children }) {
  const onSpatialReady = useCallback(() => {
    try {
      registerPicoSpatialLabScenes()
      if (typeof console !== 'undefined' && console.info) {
        console.info('[pico-webapp] SpatialBoot ready — lab initScene registered')
      }
    } catch (error) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[pico-webapp] SpatialBoot onReady register failed', error?.message || error)
      }
    }
  }, [])

  return <SpatialBoot onReady={onSpatialReady}>{children}</SpatialBoot>
}
