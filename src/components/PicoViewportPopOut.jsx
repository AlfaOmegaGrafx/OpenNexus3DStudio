/** @jsxImportSource @webspatial/react-sdk */
import React, { useEffect, useRef, useState } from 'react'
import { Model } from '@webspatial/react-sdk'
import { detectPicoWebRuntime, isPicoWebAppRuntime } from '../library/picoWebAppRuntime.js'
import {
  isPicoSpatialModelName,
  nativePicoModelUrlFromAssetUrl,
  nativePicoModelUrlFromJobId,
  picoPopOutControllerGesture,
  picoPopOutControllerHand,
  picoPopOutDollyMatrix,
  picoPopOutDragMatrix,
  picoPopOutFloorBox,
  picoPopOutHandPosition,
  picoPopOutIsCameraReset,
  picoPopOutMatrixFromViewer,
  picoPopOutPitchFromPolar,
  picoPopOutYawFromAzimuth,
  PICO_HAND_PX_PER_METER,
  picoPopOutOrbitMatrix,
  picoPopOutStickCommand,
  picoPopOutTriggerMode,
  picoPopOutZoomFromMove,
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

function handSamples() {
  const pads = Array.from(controllerPads() || []).filter((pad) => pad && pad.connected !== false)
  const hands = { left: null, right: null }
  pads.forEach((pad, index) => {
    const side = picoPopOutControllerHand(pad, index, pads.length)
    if (side !== 'left' && side !== 'right') return
    const trigger = !!(pad.buttons?.[0]?.pressed || Number(pad.buttons?.[0]?.value) > 0.45)
    hands[side] = { trigger, position: picoPopOutHandPosition(pad) }
  })
  return hands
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
  const latestView = useRef(null)
  const viewRest = useRef(null)
  const applyingView = useRef(false)
  const handAnchor = useRef({ left: null, right: null })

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
    applyingView.current = true
    const next = picoPopOutMatrixFromViewer(view, viewRest.current)
    node.entityTransform = next
    committed.current = DOMMatrix.fromMatrix(next)
    dragStart.current = null
    rotateStart.current = null
    magnifyStart.current = null
    applyingView.current = false
  }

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
    let frame = 0
    let last = performance.now()
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
      last = now
      const node = modelRef.current
      if (node && !applyingView.current) {
        const hands = handSamples()
        const leftDown = !!hands.left?.trigger
        const rightDown = !!hands.right?.trigger
        const moved = (side) => {
          const current = hands[side]?.position
          const previous = handAnchor.current[side]
          if (!current) return null
          if (!previous) {
            handAnchor.current[side] = current
            return null
          }
          handAnchor.current[side] = current
          return {
            x: (current.x - previous.x) * PICO_HAND_PX_PER_METER,
            y: (current.y - previous.y) * PICO_HAND_PX_PER_METER,
            z: (current.z - previous.z) * PICO_HAND_PX_PER_METER,
          }
        }
        if (!leftDown) handAnchor.current.left = hands.left?.position || null
        if (!rightDown) handAnchor.current.right = hands.right?.position || null
        const pose = currentPose(node)
        const step = 900 * dt
        let next = null
        if (leftDown && !rightDown) {
          const sample = moved('left')
          if (sample) next = picoPopOutDragMatrix(pose, { x: sample.x, y: sample.y, z: 0 })
        } else if (rightDown && !leftDown) {
          const sample = moved('right')
          if (sample) next = picoPopOutOrbitMatrix(pose, { x: sample.x, y: sample.y }, window.innerHeight || 720)
        } else if (leftDown && rightDown) {
          const sample = moved('left') || moved('right')
          if (sample) {
            next = picoPopOutDollyMatrix(
              pose,
              picoPopOutZoomFromMove(sample.x / PICO_HAND_PX_PER_METER, sample.y / PICO_HAND_PX_PER_METER, sample.z / PICO_HAND_PX_PER_METER),
            )
          }
        }
        if (!next) {
          const command = picoPopOutStickCommand(controllerPads())
          if (command?.mode === 'pan') next = picoPopOutDragMatrix(pose, { x: -command.x * step, y: command.y * step, z: 0 })
          else if (command?.mode === 'orbit') next = picoPopOutOrbitMatrix(pose, { x: command.x * step, y: command.y * step }, window.innerHeight || 720)
        }
        if (next) {
          node.entityTransform = next
          committed.current = DOMMatrix.fromMatrix(next)
        }
      }
      frame = window.requestAnimationFrame(tick)
    }
    frame = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frame)
  }, [modelUrl])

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
        committed.current = currentPose(modelRef.current)
        if (latestView.current) applyViewer(latestView.current)
        console.info('[pico-webapp] viewport pop-out loaded', { src: modelUrl, yaw: PICO_POP_OUT_YAW_DEGREES })
      }}
      onSpatialDragStart={() => {
        const mode = picoPopOutTriggerMode(controllerPads())
        if (!mode) {
          restoreCommittedPose()
          return
        }
        dragStart.current = currentPose(modelRef.current)
      }}
      onSpatialDrag={(event) => {
        const start = dragStart.current
        const node = modelRef.current
        const mode = picoPopOutTriggerMode(controllerPads())
        if (!mode || !start || !node) return
        const translation = event?.detail?.translation3D || {}
        const dx = Number(translation.x) || 0
        const dy = Number(translation.y) || 0
        const dz = Number(translation.z) || 0
        const next = mode === 'pan'
          ? picoPopOutDragMatrix(start, { x: dx, y: dy, z: 0 })
          : mode === 'dolly'
            ? picoPopOutDollyMatrix(start, picoPopOutZoomFromMove(dx / 400, dy / 400, dz / 400))
            : picoPopOutOrbitMatrix(start, { x: dx, y: dy }, window.innerHeight)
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
