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

function readViewportLightUi() {
  const light = document.querySelector('.light-intensity-controls input.control-slider')
  const lightUi = Number(light?.value)
  return Number.isFinite(lightUi) ? lightUi : 1
}

/**
 * Fetch a mesh through the Vite lighting bake (strong key emissive + demetalize),
 * then return the plain-http Model URL Spatial Engine can load.
 */
async function bakePicoSpatialModel(body, filename, lightUi) {
  const response = await fetch('/__pico_spatial_model', {
    method: 'POST',
    headers: {
      'X-Filename': picoSpatialCacheFilename(filename),
      'X-Viewport-Light': String(lightUi),
    },
    body,
  })
  if (!response.ok) throw new Error(`cache ${response.status}`)
  const data = await response.json()
  if (!data?.url) throw new Error('cache missing url')
  return data.url
}

/**
 * Pico Web App only. A loaded GLB/VRM is also placed as a native 3D model
 * in front of the flat window. Desktop browsers render nothing.
 */
export default function PicoViewportPopOut() {
  const [modelUrl, setModelUrl] = useState(null)
  const [box, setBox] = useState(null)
  const [lightUi, setLightUi] = useState(1)
  const modelRef = useRef(null)
  const latestView = useRef(null)
  const viewRest = useRef(null)
  const baseMatrix = useRef(null)
  const lastDetail = useRef(null)
  const placeGen = useRef(0)
  const placeRef = useRef(null)

  const applyViewer = (view) => {
    if (!view) return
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
    const matrix = picoPopOutMatrixFromViewer(view, viewRest.current)
    baseMatrix.current = matrix
    if (modelRef.current) modelRef.current.entityTransform = matrix
  }

  useEffect(() => {
    let cancelled = false
    const place = async (detail, lightOverride) => {
      if (!isPicoWebAppRuntime(detectPicoWebRuntime())) return
      // Kimodo / text-to-motion is a clip on the existing mesh — keep the shared avatar.
      if (detail?.motion) return
      if (detail) lastDetail.current = detail
      const source = detail || lastDetail.current
      if (!source) return

      const light = Number.isFinite(lightOverride) ? lightOverride : readViewportLightUi()
      if (!cancelled) setLightUi(light)
      const gen = ++placeGen.current

      const fromJob =
        nativePicoModelUrlFromJobId(source?.jobId, location) ||
        nativePicoModelUrlFromAssetUrl(source?.url, location)
      if (fromJob) {
        try {
          // Prefer Vite proxy so we can bake lighting; fall back to raw job URL.
          const proxyPath = source?.jobId
            ? `/__dev_dgx_proxy/api/v1/system/jobs/${source.jobId}/download`
            : null
          const src = proxyPath || source?.url
          if (src) {
            const meshRes = await fetch(src)
            if (!meshRes.ok) throw new Error(`job fetch ${meshRes.status}`)
            const baked = await bakePicoSpatialModel(
              await meshRes.blob(),
              `${source.jobId || 'job'}.glb`,
              light,
            )
            if (cancelled || gen !== placeGen.current) return
            console.info('[pico-webapp] viewport pop-out', { src: baked, baked: true, lightUi: light })
            setModelUrl(baked)
            return
          }
        } catch (error) {
          if (cancelled || gen !== placeGen.current) return
          console.warn('[pico-webapp] viewport pop-out bake failed; raw job url', error?.message || error)
          console.info('[pico-webapp] viewport pop-out', { src: fromJob })
          setModelUrl(fromJob)
          return
        }
      }

      const file = source?.file
      if (!file || !isPicoSpatialModelName(file.name)) return
      console.info('[pico-webapp] viewport pop-out start', { file: file.name, lightUi: light })
      try {
        const baked = await bakePicoSpatialModel(file, file.name, light)
        if (cancelled || gen !== placeGen.current) return
        console.info('[pico-webapp] viewport pop-out', { src: baked, file: file.name, lightUi: light })
        setModelUrl(baked)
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
    placeRef.current = place
    return () => {
      cancelled = true
      placeRef.current = null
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
    const slider = document.querySelector('.light-intensity-controls input.control-slider')
    if (!slider) return undefined
    let timer = null
    const onInput = () => {
      const next = readViewportLightUi()
      setLightUi(next)
      clearTimeout(timer)
      // Debounce re-bake so the Light slider visibly updates Shared Space.
      timer = setTimeout(() => {
        void placeRef.current?.(null, next)
      }, 180)
    }
    slider.addEventListener('input', onInput)
    slider.addEventListener('change', onInput)
    return () => {
      clearTimeout(timer)
      slider.removeEventListener('input', onInput)
      slider.removeEventListener('change', onInput)
    }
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

  const onModelLoad = () => {
    viewRest.current = latestView.current ? { ...latestView.current } : null
    const seat = picoPopOutSeatMatrix()
    baseMatrix.current = seat
    if (modelRef.current) modelRef.current.entityTransform = seat
    if (latestView.current) applyViewer(latestView.current)
    void modelRef.current?.play?.()
    console.info('[pico-webapp] viewport pop-out loaded', {
      src: modelUrl,
      yaw: PICO_POP_OUT_YAW_DEGREES,
      lightUi,
    })
  }

  return (
    <Model
      ref={modelRef}
      enable-xr
      src={modelUrl}
      autoPlay
      loop
      onLoad={onModelLoad}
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
