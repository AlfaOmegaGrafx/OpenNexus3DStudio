/** @jsxImportSource @webspatial/react-sdk */
import React, { useEffect, useRef, useState } from 'react'
import { Model } from '@webspatial/react-sdk'
import { detectPicoWebRuntime, isPicoWebAppRuntime } from '../library/picoWebAppRuntime.js'
import {
  isPicoSpatialModelName,
  nativePicoModelUrlFromAssetUrl,
  nativePicoModelUrlFromJobId,
  picoPopOutFloorBox,
  picoSpatialCacheFilename,
  PICO_POP_OUT_BRIGHTNESS,
  PICO_POP_OUT_FORWARD_PX,
  PICO_POP_OUT_YAW_DEGREES,
} from '../library/picoViewportPopOut.js'

function seatPopOutModel(node) {
  if (!node) return
  const matrix = new DOMMatrix()
  matrix.rotateSelf(0, PICO_POP_OUT_YAW_DEGREES, 0)
  node.entityTransform = matrix
}

/**
 * Pico Web App only. A loaded GLB/VRM is also placed as a native 3D model
 * in front of the flat window. Desktop browsers render nothing.
 */
export default function PicoViewportPopOut() {
  const [modelUrl, setModelUrl] = useState(null)
  const [box, setBox] = useState(null)
  const modelRef = useRef(null)
  const enabled =
    typeof window !== 'undefined' && isPicoWebAppRuntime(detectPicoWebRuntime())

  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    const place = async (detail) => {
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
      try {
        const response = await fetch('/__pico_spatial_model', {
          method: 'POST',
          headers: { 'X-Filename': picoSpatialCacheFilename(file.name) },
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
  }, [enabled])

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

  if (!enabled || !modelUrl || !box) return null

  return (
    <Model
      ref={modelRef}
      enable-xr
      src={modelUrl}
      onLoad={() => {
        seatPopOutModel(modelRef.current)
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
