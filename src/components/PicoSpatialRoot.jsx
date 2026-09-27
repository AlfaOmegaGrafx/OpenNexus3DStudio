import React, { useCallback } from 'react'
import { SpatialBoot } from '@webspatial/react-sdk'
import { registerPicoSpatialLabScenes } from '../library/picoLabWindows.js'
import { applyPicoStartSceneOriginFaceSize } from '../library/picoWebAppRuntime.js'
import { runPicoVolumeDebugOnSpatialReady } from '../library/picoVolumeDebug.js'
import PicoVolumeDepthProbe from './PicoVolumeDepthProbe.jsx'
import PicoViewportPopOut from './PicoViewportPopOut.jsx'

/**
 * WebSpatial SpatialBoot — enables spatial UI in PICO Web App Runtime.
 * Ordinary browsers skip the heavy path (SDK no-op).
 *
 * Do NOT set jsxImportSource to @webspatial/react-sdk: this repo uses
 * styled-components, which current WebSpatial SDK does not support.
 *
 * onReady: re-register named lab scenes once the spatial session exists so
 * initScene defaultSize is live (boot-time register alone is too early).
 * Also restore Start Scene face size to the live viewport (px) with
 * worldScaling fixed. Start Scene is window type (same as labs) — volume
 * Start Scene looked square despite landscape CSS size. Labs stay window.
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
    void applyPicoStartSceneOriginFaceSize().catch((error) => {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[pico-webapp] Start Scene size restore failed', error?.message || error)
      }
    })
    void runPicoVolumeDebugOnSpatialReady().catch((error) => {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[pico-webapp] volume-debug failed', error?.message || error)
      }
    })
  }, [])

  return (
    <SpatialBoot onReady={onSpatialReady}>
      <PicoVolumeDepthProbe />
      <PicoViewportPopOut />
      {children}
    </SpatialBoot>
  )
}
