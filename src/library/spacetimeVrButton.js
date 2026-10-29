/**
 * Space-Time XR Enter VR — match main OpenNexus Formal success path.
 * Evidence 2026-10-07: Formal start page `/` Enter VR succeeded with
 * optional bounded-floor + hand-tracking; `/spacetime-xr` sibling got
 * NotSupportedError. Try the same sessionInit first; if the sibling rejects,
 * fall back to Shared Space walker immerse (never full-fabric GLB — OOM).
 */
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { XR_HAND_TRACKING_FEATURE } from './sceneManagerXrConstants.js';
import { XR_EXPRESSION_TRACKING_FEATURE } from './xrExpressionTrackingDriver.js';
import { detectPicoWebRuntime, isPicoWebAppRuntime } from './picoWebAppRuntime.js';
import { requestSpacetimeSharedSpaceImmerse } from './spacetimeFabricSharedSpace.js';

/** @type {import('three').WebGLRenderer|null} */
let _boundRenderer = null;

/** Same optional feature list as sceneManager Enter VR (Formal success @ 15:46). */
const SPACETIME_VR_OPTIONAL_FEATURES = [
  'bounded-floor',
  'local-floor',
  'local',
  'viewer',
  XR_HAND_TRACKING_FEATURE,
  XR_EXPRESSION_TRACKING_FEATURE,
];

/**
 * @param {import('three').WebGLRenderer} renderer
 * @returns {Promise<XRSession|null>}
 */
export async function requestSpacetimeVrSession(renderer) {
  if (!renderer?.xr) {
    console.error('[spacetime-xr] WebXR unavailable');
    return null;
  }

  const picoFormal = isPicoWebAppRuntime(detectPicoWebRuntime());

  if (!navigator.xr) {
    console.error('[spacetime-xr] WebXR unavailable');
    if (picoFormal) requestSpacetimeSharedSpaceImmerse();
    return null;
  }

  try {
    if (picoFormal) {
      console.warn(
        '[pico-webapp] immersive-vr leaves Shared Space for XrHostActivityShell (Full Space). Expect a second tray; return via OS library/recents.',
      );
    }

    const supported = await navigator.xr.isSessionSupported('immersive-vr');
    if (!supported) {
      console.error('[spacetime-xr] immersive-vr not supported');
      if (picoFormal) requestSpacetimeSharedSpaceImmerse();
      return null;
    }

    // Match main OpenNexus Formal success: empty required, optional floors + hands.
    // Then fall back if sibling Spatial Scene rejects the config.
    const attempts = [
      {
        requiredFeatures: [],
        optionalFeatures: [...SPACETIME_VR_OPTIONAL_FEATURES],
      },
      {
        requiredFeatures: [],
        optionalFeatures: [
          'bounded-floor',
          'local-floor',
          'local',
          'viewer',
          XR_HAND_TRACKING_FEATURE,
        ],
      },
      {
        requiredFeatures: [],
        optionalFeatures: ['local-floor', 'local', 'viewer'],
      },
      {
        requiredFeatures: [],
        optionalFeatures: ['local', 'viewer'],
      },
    ];

    let lastErr = null;
    for (const sessionInit of attempts) {
      try {
        const session = await navigator.xr.requestSession('immersive-vr', sessionInit);
        await renderer.xr.setSession(session);
        console.info('[spacetime-xr] VR session started', {
          features: session.enabledFeatures ? [...session.enabledFeatures] : [],
          sessionInit,
        });
        return session;
      } catch (err) {
        lastErr = err;
        console.warn(
          '[spacetime-xr] VR attempt failed',
          sessionInit.optionalFeatures?.slice(0, 3),
          err?.name || err?.message || err,
        );
      }
    }

    console.error('[spacetime-xr] VR session failed', lastErr);
    // Sibling Formal windows often reject immersive-vr; walker Shared Space still works.
    if (picoFormal) {
      console.info(
        '[spacetime-xr] Falling back to Shared Space walker immerse after VR NotSupported',
      );
      requestSpacetimeSharedSpaceImmerse();
    }
    return null;
  } catch (err) {
    console.error('[spacetime-xr] VR session failed', err);
    if (picoFormal) requestSpacetimeSharedSpaceImmerse();
    return null;
  }
}

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {HTMLElement} [container]
 * @returns {HTMLButtonElement|null}
 */
export function createSpacetimeVrButton(renderer, container) {
  if (!renderer?.xr) return null;

  _boundRenderer = renderer;

  const picoFormal = isPicoWebAppRuntime(detectPicoWebRuntime());

  let vrButton;
  try {
    // Never require bounded-floor on the button — Formal sibling scenes reject it.
    // Session request still asks for it as optional (main App Formal success path).
    vrButton = VRButton.createButton(renderer, {
      requiredFeatures: [],
      optionalFeatures: [...SPACETIME_VR_OPTIONAL_FEATURES],
    });
  } catch {
    vrButton = VRButton.createButton(renderer);
  }

  if (!vrButton) return null;

  vrButton.classList.add('spacetime-xr-vr-btn');
  vrButton.title = picoFormal
    ? 'Enter VR (Formal: immersive-vr; falls back to Shared Space walker if unsupported)'
    : 'Enter Virtual Reality';
  if (picoFormal) {
    vrButton.dataset.picoWebAppImmersive = '1';
  }

  const onEnter = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    await requestSpacetimeVrSession(renderer);
  };

  vrButton.addEventListener('click', onEnter, true);

  if (container) {
    container.appendChild(vrButton);
  }

  return vrButton;
}

/**
 * Re-enter VR after a file pick (uses renderer from createSpacetimeVrButton).
 * @param {import('three').WebGLRenderer|null|undefined} [renderer]
 */
export async function reenterSpacetimeVr(renderer = _boundRenderer) {
  if (!renderer) return;
  console.info('[spacetime-xr] re-entering VR after file pick');
  await requestSpacetimeVrSession(renderer);
}
