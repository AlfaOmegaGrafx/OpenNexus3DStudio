import React, { Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route, useNavigate, useLocation } from 'react-router-dom'
import App from './App.jsx'
import { ThirdwebProvider } from 'thirdweb/react'
import { AccountProvider } from './context/AccountContext.jsx'
import './App.css'

const IwsdkImmersive = React.lazy(() => import('./pages/IwsdkImmersive.jsx'))
const SpaceTimeImmersive = React.lazy(() => import('./pages/SpaceTimeImmersive.jsx'))
const StudioPage = React.lazy(() => import('./pages/StudioPage.jsx'))
const CompanionPage = React.lazy(() => import('./pages/CompanionPage.jsx'))
import { initRemoteLogClient } from './library/remoteLogClient.js'
import { initNativeFaceBridge } from './library/nativeFaceBridge.js'
import { connectNativeFaceRelay, initNativeFaceRelayFromUrl } from './library/nativeFaceRelay.js'
import { initNativeFacePlaybackFromUrl } from './library/nativeFacePlayback.js'
import { setStudioRouteVisible } from './library/studioRouteVisibility.js'
import { startLabContinuitySync } from './library/labContinuity.js'
import { bootPicoWebAppChrome } from './library/picoLabWindows.js'
import { detectPicoWebRuntime, isPicoWebAppRuntime, shouldEnablePicoRemoteLog } from './library/picoWebAppRuntime.js'
import { installPicoWebAppKeepAlive } from './library/picoWebAppKeepAlive.js'
import { installImmersiveXrHandoff } from './library/immersiveXrHandoff.js'
import PicoSpatialRoot from './components/PicoSpatialRoot.jsx'
import PaymentWalletBridge from './components/PaymentWalletBridge.jsx'

// Remote logging (opt-in):
// - Set env: VITE_REMOTE_LOG=1
// - OR open with: ?remoteLog=1
// - OR set: localStorage.remoteLogEnabled = '1'
try {
  initNativeFaceBridge()
  initNativeFaceRelayFromUrl()
  if (typeof window !== 'undefined' && isPicoWebAppRuntime(detectPicoWebRuntime())) {
    connectNativeFaceRelay()
  }
  initNativeFacePlaybackFromUrl()
} catch (error) {
  if (typeof console !== 'undefined' && console.warn) {
    console.warn('Native face bridge init failed (non-critical):', error?.message || error)
  }
}

try {
  const nativeFaceRelayOn =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('nativeFaceRelay') === '1';
  if (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    (window.location.pathname.startsWith('/xr') ||
      window.location.pathname.startsWith('/spacetime-xr') ||
      nativeFaceRelayOn)
  ) {
    try {
      localStorage.setItem('remoteLogEnabled', '1')
    } catch {
      /* ignore */
    }
  }
  if (typeof window !== 'undefined' && shouldEnablePicoRemoteLog(detectPicoWebRuntime())) {
    try {
      localStorage.setItem('remoteLogEnabled', '1')
    } catch {
      /* ignore */
    }
  }
  initRemoteLogClient()
} catch (error) {
  // Silently fail if remote log client initialization fails
  // This prevents errors from breaking the app
  if (typeof console !== 'undefined' && console.warn) {
    console.warn('Remote log client initialization failed (non-critical):', error?.message || error)
  }
}

/** IWSDK Playwright agent tab: land on /xr automatically (dev only). */
function IwsdkAgentRedirect() {
  const navigate = useNavigate()
  const location = useLocation()

  React.useEffect(() => {
    if (
      import.meta.env.DEV &&
      typeof window !== 'undefined' &&
      window.__IWER_MCP_MANAGED &&
      location.pathname !== '/xr'
    ) {
      navigate('/xr', { replace: true })
    }
  }, [location.pathname, navigate])

  return null
}

function isStudioPath(pathname) {
  return pathname === '/studio' || pathname.startsWith('/studio/')
}

/**
 * Keep Clothing Studio React state mounted after first visit.
 * When leaving /studio, hide with display:none so TaskMeshPreview IntersectionObserver
 * drops inView and **releases WebGL** (Intel Iris ~8–16 contexts — keeping 3 live
 * previews while OpenNexus remounts starves the main viewport).
 * Mesh bytes stay in TaskMeshPreview's in-memory cache for a fast remount.
 */
function StudioKeepAlive() {
  const location = useLocation()
  const visible = isStudioPath(location.pathname)
  const [mounted, setMounted] = React.useState(visible)

  React.useEffect(() => {
    if (visible) setMounted(true)
  }, [visible])

  React.useEffect(() => {
    setStudioRouteVisible(visible)
  }, [visible])

  if (!mounted) return null

  return (
    <div
      className="studio-route-keepalive"
      aria-hidden={!visible}
      style={
        visible
          ? { minHeight: '100vh' }
          : {
              display: 'none',
            }
      }
    >
      <Suspense fallback={<div style={{ padding: 16, color: '#ccc' }}>Loading Studio…</div>}>
        <StudioPage />
      </Suspense>
    </div>
  )
}

/** Guard: never mount main App under /studio (keep-alive owns that route). */
function StudioAwareMainApp() {
  const location = useLocation()
  if (isStudioPath(location.pathname)) return null
  return <App />
}

try {
  if (typeof window !== 'undefined' && !window.__OPENNEXUS_PICO_WEBAPP__) {
    window.__OPENNEXUS_PICO_WEBAPP__ = bootPicoWebAppChrome()
  }
  if (typeof window !== 'undefined' && !window.__OPENNEXUS_PICO_KEEPALIVE__) {
    window.__OPENNEXUS_PICO_KEEPALIVE__ = installPicoWebAppKeepAlive()
  }
  if (typeof window !== 'undefined' && !window.__OPENNEXUS_IMMERSIVE_XR_HANDOFF__) {
    window.__OPENNEXUS_IMMERSIVE_XR_HANDOFF__ = installImmersiveXrHandoff()
  }
} catch (error) {
  if (typeof console !== 'undefined' && console.warn) {
    console.warn('Pico Web App boot failed (non-critical):', error?.message || error)
  }
}

const rootElement = document.getElementById('root')
const appTree = (
  <React.StrictMode>
    <PicoSpatialRoot>
    <ThirdwebProvider>
    <AccountProvider>
    <PaymentWalletBridge />
    <BrowserRouter>
      <IwsdkAgentRedirect />
      <StudioKeepAlive />
      <Routes>
        <Route
          path="/xr"
          element={
            <Suspense fallback={<div style={{ padding: 16, color: '#ccc' }}>Loading XR Lab…</div>}>
              <IwsdkImmersive />
            </Suspense>
          }
        />
        <Route
          path="/spacetime-xr"
          element={
            <Suspense fallback={<div style={{ padding: 16, color: '#ccc' }}>Loading Space-Time XR…</div>}>
              <SpaceTimeImmersive />
            </Suspense>
          }
        />
        {/* Studio is keep-alive mounted above; route keeps /studio URL matching. */}
        <Route path="/studio" element={null} />
        <Route
          path="/companion"
          element={
            <Suspense fallback={<div style={{ padding: 16, color: '#ccc' }}>Loading Companion…</div>}>
              <CompanionPage />
            </Suspense>
          }
        />
        <Route
          path="/*"
          element={
            <StudioAwareMainApp />
          }
        />
      </Routes>
    </BrowserRouter>
    </AccountProvider>
    </ThirdwebProvider>
    </PicoSpatialRoot>
  </React.StrictMode>
)

// LAN lab continuity: PC ↔ headset share viewport / Clothing / Companion / XR Lab snapshot.
try {
  if (typeof window !== 'undefined' && !window.__OPENNEXUS_LAB_CONTINUITY__) {
    window.__OPENNEXUS_LAB_CONTINUITY__ = startLabContinuitySync()
  }
} catch (error) {
  if (typeof console !== 'undefined' && console.warn) {
    console.warn('Lab continuity init failed (non-critical):', error?.message || error)
  }
}

// Vite HMR re-executes this module; re-createRoot breaks SceneProvider on device.
if (!window.__CS_REACT_ROOT__) {
  window.__CS_REACT_ROOT__ = ReactDOM.createRoot(rootElement)
}
window.__CS_REACT_ROOT__.render(appTree)