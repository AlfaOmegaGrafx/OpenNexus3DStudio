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
import {
  PICO_SHARED_SPACE_CLEAR_EVENT,
  PICO_SHARED_SPACE_MODEL_EVENT,
  PICO_SHARED_SPACE_ORBIT_EVENT,
  isPicoSharedSpaceFetchUrl,
  rectFromElement,
} from '../library/picoSharedSpaceBus.js'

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

/** Catch native Model render crashes so Formal lab pages stay usable. */
class PicoSharedSpaceModelBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.warn('[pico-webapp] shared-space Model crashed (lab page kept)', error?.message || error)
    this.props.onFail?.()
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.failed) {
      this.setState({ failed: false })
    }
  }

  render() {
    if (this.state.failed) return null
    return this.props.children
  }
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
  const anchorRef = useRef({ selector: '.main-viewport', rect: null })

  const resolveAnchorRect = () => {
    const stored = anchorRef.current?.rect
    if (stored && stored.width > 40 && stored.height > 40) return stored
    const selector = anchorRef.current?.selector || '.main-viewport'
    const el =
      (typeof document !== 'undefined' && selector && document.querySelector(selector)) ||
      (typeof document !== 'undefined' && document.querySelector('.main-viewport'))
    return rectFromElement(el)
  }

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
      if (detail) {
        lastDetail.current = detail
        if (detail.anchorRect) {
          anchorRef.current = {
            selector: detail.anchor || anchorRef.current.selector,
            rect: detail.anchorRect,
          }
        } else if (detail.anchor) {
          anchorRef.current = { selector: detail.anchor, rect: null }
        }
      }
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
      if (file && isPicoSpatialModelName(file.name)) {
        console.info('[pico-webapp] viewport pop-out start', { file: file.name, lightUi: light })
        try {
          const baked = await bakePicoSpatialModel(file, file.name, light)
          if (cancelled || gen !== placeGen.current) return
          console.info('[pico-webapp] viewport pop-out', { src: baked, file: file.name, lightUi: light })
          setModelUrl(baked)
        } catch (error) {
          console.warn('[pico-webapp] viewport pop-out cache failed', error?.message || error)
        }
        return
      }

      // Space-Time / Companion / Studio card URLs (blob: or job download) — bake when fetchable.
      const rawUrl = String(source?.url || '').trim()
      if (rawUrl && isPicoSharedSpaceFetchUrl(rawUrl)) {
        try {
          const meshRes = await fetch(rawUrl)
          if (!meshRes.ok) throw new Error(`url fetch ${meshRes.status}`)
          const leaf = rawUrl.split('?')[0].split('/').pop() || 'model.glb'
          const nameGuess = isPicoSpatialModelName(leaf) ? leaf : `${leaf || 'model'}.glb`
          const baked = await bakePicoSpatialModel(await meshRes.blob(), nameGuess, light)
          if (cancelled || gen !== placeGen.current) return
          console.info('[pico-webapp] viewport pop-out', { src: baked, baked: true, from: 'url', lightUi: light })
          setModelUrl(baked)
        } catch (error) {
          if (cancelled || gen !== placeGen.current) return
          console.warn('[pico-webapp] viewport pop-out url bake failed', error?.message || error)
        }
      }
    }
    const onSource = (event) => {
      void place(event?.detail)
    }
    const onComplete = (event) => {
      // Main OpenNexus viewport only — Clothing Studio cards must opt in via pointer.
      void place(event?.detail)
    }
    const onClear = () => {
      if (cancelled) return
      lastDetail.current = null
      setModelUrl(null)
      setBox(null)
    }
    window.addEventListener(PICO_SHARED_SPACE_MODEL_EVENT, onSource)
    window.addEventListener('viewportLoadComplete', onComplete)
    window.addEventListener(PICO_SHARED_SPACE_CLEAR_EVENT, onClear)
    placeRef.current = place
    return () => {
      cancelled = true
      placeRef.current = null
      window.removeEventListener(PICO_SHARED_SPACE_MODEL_EVENT, onSource)
      window.removeEventListener('viewportLoadComplete', onComplete)
      window.removeEventListener(PICO_SHARED_SPACE_CLEAR_EVENT, onClear)
    }
  }, [])

  useEffect(() => {
    const onOrbit = (event) => {
      const view = event?.detail
      if (!view) return
      latestView.current = view
      applyViewer(view)
    }
    window.addEventListener(PICO_SHARED_SPACE_ORBIT_EVENT, onOrbit)
    return () => window.removeEventListener(PICO_SHARED_SPACE_ORBIT_EVENT, onOrbit)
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
      const rect = resolveAnchorRect()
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
    <PicoSharedSpaceModelBoundary
      resetKey={modelUrl}
      onFail={() => {
        setModelUrl(null)
        setBox(null)
      }}
    >
      <Model
        ref={modelRef}
        enable-xr
        src={modelUrl}
        autoPlay
        loop
        onLoad={onModelLoad}
        onError={() => {
          console.warn('[pico-webapp] viewport pop-out failed', { src: modelUrl })
          setModelUrl(null)
          setBox(null)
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
    </PicoSharedSpaceModelBoundary>
  )
}
