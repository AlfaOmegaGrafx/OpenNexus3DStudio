/** @jsxImportSource @webspatial/react-sdk */
import React, { useEffect, useRef, useState } from 'react'
import { Model } from '@webspatial/react-sdk'
import { detectPicoWebRuntime, isPicoWebAppRuntime } from '../library/picoWebAppRuntime.js'
import {
  isPicoSpatialModelName,
  nativePicoModelUrlFromAssetUrl,
  nativePicoModelUrlFromJobId,
  picoPopOutFloorBox,
  picoPopOutIsCameraReset,
  picoPopOutMatrixFromViewer,
  picoPopOutPitchFromPolar,
  picoPopOutYawFromAzimuth,
  picoPopOutSeatMatrix,
  picoSpatialCacheFilename,
  PICO_POP_OUT_BRIGHTNESS,
  PICO_POP_OUT_FORWARD_PX,
  PICO_POP_OUT_YAW_DEGREES,
} from '../library/picoViewportPopOut.js'

function seatPopOutModel(node) {
  if (!node) return
  node.entityTransform = picoPopOutSeatMatrix()
}

/**
 * Pico Web App only. A loaded GLB/VRM is also placed as a native 3D model
 * in front of the flat window. Desktop browsers render nothing.
 */
export default function PicoViewportPopOut() {
  const [modelUrl, setModelUrl] = useState(null)
  const [box, setBox] = useState(null)
  const modelRef = useRef(null)
  const latestView = useRef(null)
  const viewRest = useRef(null)

  const applyViewer = (view) => {
    const node = modelRef.current
    if (!node || !view) return
    const reseat = !viewRest.current || picoPopOutIsCameraReset(view)
    if (reseat) {
      viewRest.current = { ...view }
      console.info('[pico-webapp] view rotation sync', {
        polarDeg: Number(view.polar) * (180 / Math.PI),
        pitchDeg: picoPopOutPitchFromPolar(view.polar),
        azimuthDeg: Number(view.azimuth) * (180 / Math.PI),
        yawDeg: picoPopOutYawFromAzimuth(view.azimuth),
        reset: picoPopOutIsCameraReset(view),
      })
    }
    node.entityTransform = picoPopOutMatrixFromViewer(view, viewRest.current)
  }

  useEffect(() => {
    let cancelled = false
    const place = async (detail) => {
      if (!isPicoWebAppRuntime(detectPicoWebRuntime())) return
      if (detail?.motion) return
      const fromJob =
        nativePicoModelUrlFromJobId(detail?.jobId) ||
        nativePicoModelUrlFromAssetUrl(detail?.url)
      if (fromJob) {
        console.info('[pico-webapp] viewport pop-out', { src: fromJob })
        if (!cancelled) setModelUrl(fromJob)
        return
      }
      const file = detail?.file
      if (!file || !isPicoSpatialModelName(file.name)) return
      console.info('[pico-webapp] viewport pop-out start', { file: file.name })
      try {
        const light = document.querySelector('.light-intensity-controls input.control-slider')
        const lightUi = Number(light?.value)
        const response = await fetch('/__pico_spatial_model', {
          method: 'POST',
          headers: {
            'X-Filename': picoSpatialCacheFilename(file.name),
            'X-Viewport-Light': String(Number.isFinite(lightUi) ? lightUi : 1),
          },
          body: file,
        })
        if (!response.ok) throw new Error(`cache ${response.status}`)
        const data = await response.json()
        if (!data?.url || cancelled) return
        console.info('[pico-webapp] viewport pop-out', { src: data.url, file: file.name })
        setModelUrl(data.url)
      } catch (error) {
        console.warn('[pico-webapp] viewport pop-out cache failed', error?.message || error)
      }
    }
    const onSource = (event) => {
      void place(event?.detail)
    }
    const onComplete = (event) => {
      void place(event?.detail)
    }
    window.addEventListener('opennexus-viewport-model-source', onSource)
    window.addEventListener('viewportLoadComplete', onComplete)
    return () => {
      cancelled = true
      window.removeEventListener('opennexus-viewport-model-source', onSource)
      window.removeEventListener('viewportLoadComplete', onComplete)
    }
  }, [])

  useEffect(() => {
    const onOrbit = (event) => {
      const view = event?.detail
      if (!view) return
      latestView.current = view
      applyViewer(view)
    }
    window.addEventListener('opennexus-viewport-orbit', onOrbit)
    return () => window.removeEventListener('opennexus-viewport-orbit', onOrbit)
  }, [])

  useEffect(() => {
    if (!modelUrl) return undefined
    const measure = () => {
      const viewport = document.querySelector('.main-viewport')
      const rect = viewport?.getBoundingClientRect()
      setBox(picoPopOutFloorBox(rect || null, window.innerWidth, window.innerHeight))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [modelUrl])

  if (!modelUrl || !box || !isPicoWebAppRuntime(detectPicoWebRuntime())) return null

  return (
    <Model
      ref={modelRef}
      enable-xr
      src={modelUrl}
      onLoad={() => {
        viewRest.current = latestView.current ? { ...latestView.current } : null
        seatPopOutModel(modelRef.current)
        if (latestView.current) applyViewer(latestView.current)
        console.info('[pico-webapp] viewport pop-out loaded', { src: modelUrl, yaw: PICO_POP_OUT_YAW_DEGREES })
      }}
      onError={() => {
        console.warn('[pico-webapp] viewport pop-out failed', { src: modelUrl })
      }}
      style={{
        position: 'fixed',
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        zIndex: 4,
        pointerEvents: 'none',
        transform: `translateZ(${PICO_POP_OUT_FORWARD_PX}px)`,
        filter: `brightness(${PICO_POP_OUT_BRIGHTNESS})`,
        background: 'transparent',
      }}
    />
  )
}
