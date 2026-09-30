/** @jsxImportSource @webspatial/react-sdk */
import React, { useEffect, useRef, useState } from 'react'
import { Model } from '@webspatial/react-sdk'
import { detectPicoWebRuntime, isPicoWebAppRuntime } from '../library/picoWebAppRuntime.js'
import {
  isPicoSpatialModelName,
  nativePicoModelUrlFromAssetUrl,
  nativePicoModelUrlFromJobId,
  picoPopOutControllerGesture,
  picoPopOutDollyMatrix,
  picoPopOutDragMatrix,
  picoPopOutFloorBox,
  picoPopOutNavMode,
  picoPopOutOrbitMatrix,
  picoPopOutRotateMatrix,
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

function currentPose(node) {
  if (!node?.entityTransform) return picoPopOutSeatMatrix()
  return DOMMatrix.fromMatrix(node.entityTransform)
}

function controllerPads() {
  return typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []
}

function controllerGesture() {
  return picoPopOutControllerGesture(controllerPads())
}

function navMode() {
  return picoPopOutNavMode(controllerPads())
}

/**
 * Pico Web App only. A loaded GLB/VRM is also placed as a native 3D model
 * in front of the flat window. Desktop browsers render nothing.
 */
export default function PicoViewportPopOut() {
  const [modelUrl, setModelUrl] = useState(null)
  const [box, setBox] = useState(null)
  const modelRef = useRef(null)
  const dragStart = useRef(null)
  const rotateStart = useRef(null)
  const magnifyStart = useRef(null)
  const committed = useRef(null)

  const restoreCommittedPose = () => {
    const node = modelRef.current
    const pose = committed.current
    if (!node || !pose) return
    node.entityTransform = DOMMatrix.fromMatrix(pose)
    dragStart.current = null
    rotateStart.current = null
    magnifyStart.current = null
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
        seatPopOutModel(modelRef.current)
        committed.current = currentPose(modelRef.current)
        console.info('[pico-webapp] viewport pop-out loaded', { src: modelUrl, yaw: PICO_POP_OUT_YAW_DEGREES })
      }}
      onSpatialDragStart={() => {
        if (!navMode()) {
          restoreCommittedPose()
          return
        }
        dragStart.current = currentPose(modelRef.current)
      }}
      onSpatialDrag={(event) => {
        const start = dragStart.current
        const node = modelRef.current
        const mode = navMode()
        if (!mode || !start || !node) return
        const translation = event?.detail?.translation3D
        const next = mode === 'pan'
          ? picoPopOutDragMatrix(start, translation)
          : picoPopOutOrbitMatrix(start, translation, window.innerHeight)
        node.entityTransform = next
        committed.current = DOMMatrix.fromMatrix(next)
      }}
      onSpatialDragEnd={() => {
        dragStart.current = null
      }}
      onSpatialRotate={(event) => {
        if (!controllerGesture()) return
        if (!rotateStart.current) rotateStart.current = currentPose(modelRef.current)
        const node = modelRef.current
        if (!rotateStart.current || !node) return
        const next = picoPopOutRotateMatrix(rotateStart.current, event?.detail?.quaternion)
        node.entityTransform = next
        committed.current = DOMMatrix.fromMatrix(next)
      }}
      onSpatialRotateEnd={() => {
        rotateStart.current = null
      }}
      onSpatialMagnify={(event) => {
        if (!controllerGesture()) return
        if (!magnifyStart.current) magnifyStart.current = currentPose(modelRef.current)
        const node = modelRef.current
        if (!magnifyStart.current || !node) return
        const next = picoPopOutDollyMatrix(magnifyStart.current, event?.detail?.magnification)
        node.entityTransform = next
        committed.current = DOMMatrix.fromMatrix(next)
      }}
      onSpatialMagnifyEnd={() => {
        magnifyStart.current = null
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
