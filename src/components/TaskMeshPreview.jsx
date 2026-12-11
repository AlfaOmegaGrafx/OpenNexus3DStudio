import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { get3daigcAuthHeaders } from '../library/taskManager.js';
import { resolveTaskModelUrl, rigCardPreviewUrl } from '../library/taskModelUrl.js';
import { inferPreviewMeshFormat, parsePreviewMeshBuffer } from '../library/taskMeshPreviewLoad.js';
import { disposeSplatMesh, loadSplatMesh } from '../library/sparkSplatManager.js';
import {
  clothingSlotShowsBone,
  getBoneDisplayWorldPosition,
  getPrimarySkeletonBones,
  getSkeletonJointSphereRadius,
  getSkeletonJointSphereRadiusForBone,
} from '../library/rigBoneUtils.js';
import { meshPreviewViewLimits } from '../library/taskMeshPreviewClip.js';
import {
  getStudioRouteVisible,
  subscribeStudioRouteVisible,
} from '../library/studioRouteVisibility.js';
import {
  claimPicoSharedSpaceOrbit,
  isPicoSharedSpaceStudioHost,
  picoSharedSpaceOrbitFromControls,
  publishPicoSharedSpaceModel,
  publishPicoSharedSpaceOrbit,
  rectFromElement,
  releasePicoSharedSpaceOrbit,
} from '../library/picoSharedSpaceBus.js';
import './TaskMeshPreview.css';

/**
 * Chrome / ANGLE typically allow ~8–16 WebGL contexts per process. Task Manager
 * can list 100+ completed mesh jobs — never mount that many Orbit canvases or the
 * main OpenNexus viewport loses context (`THREE.WebGLRenderer: Context Lost`).
 * Clothing Studio stage grid (mesh + rig + garments) needs a higher cap while the
 * Studio route is visible — otherwise on-screen thumbs stay on "Preview queued…"
 * forever because nothing scrolls out of view to free a slot.
 */
export const MAX_LIVE_TASK_MESH_PREVIEWS = 3;
/** Studio stage: body mesh + rig + up to 8 default garments (App unmounted on /studio). */
export const MAX_LIVE_TASK_MESH_PREVIEWS_STUDIO = 10;

let livePreviewCount = 0;
/** @type {Array<() => void>} */
const previewSlotWaiters = [];

function maxLiveTaskMeshPreviews() {
  return getStudioRouteVisible()
    ? MAX_LIVE_TASK_MESH_PREVIEWS_STUDIO
    : MAX_LIVE_TASK_MESH_PREVIEWS;
}

function tryGrantPreviewWaiters() {
  while (previewSlotWaiters.length > 0 && livePreviewCount < maxLiveTaskMeshPreviews()) {
    const next = previewSlotWaiters.shift();
    if (next) next();
  }
}

/**
 * Largest file a stage card will download. Lite head+bones rigs are ~118 MB VRM /
 * ~87 MB GLB; older template-wrap VRMs (~600 MB) still stay out of the card.
 */
export const TASK_MESH_CARD_MAX_BYTES = 160 * 1024 * 1024;
export const TASK_MESH_CARD_TOO_LARGE_MESSAGE =
  'Rigged file is too large for this card. Use Open in viewport.';

function isVrmMeshUrl(url) {
  if (typeof url !== 'string') return false;
  if (/[?&]asset=vrm(?:&|#|$)/i.test(url)) return true;
  const path = url.split(/[?#]/)[0];
  return /\.vrm$/i.test(path);
}

/**
 * Ordered URLs a stage card should try. Job downloads can be served as the
 * skinned preview GLB (`?asset=glb&preview=1`, cached by the API as
 * `<stem>.preview.glb`). Rigged cards (VRM URLs, or `preferPreview`) try that
 * first; plain mesh cards keep the original first and only fall back to the
 * preview when the original is too large or fails.
 * @param {string|null|undefined} meshUrl
 * @param {{ preferPreview?: boolean }} [options]
 * @returns {string[]}
 */
export function taskMeshCardUrlCandidates(meshUrl, { preferPreview = false } = {}) {
  if (!meshUrl || typeof meshUrl !== 'string') return [];
  const preview = rigCardPreviewUrl(meshUrl);
  if (!preview || preview === meshUrl) return [meshUrl];
  return preferPreview || isVrmMeshUrl(meshUrl) ? [preview, meshUrl] : [meshUrl, preview];
}

/** In-memory GLB bytes so remount / keep-alive resume skips a second network fetch. */
const MESH_BUFFER_CACHE_MAX = 12;
/** @type {Map<string, ArrayBuffer>} */
const meshBufferCache = new Map();

function cacheMeshBuffer(key, buffer) {
  if (!key || !buffer) return;
  if (meshBufferCache.has(key)) meshBufferCache.delete(key);
  meshBufferCache.set(key, buffer);
  while (meshBufferCache.size > MESH_BUFFER_CACHE_MAX) {
    const oldest = meshBufferCache.keys().next().value;
    meshBufferCache.delete(oldest);
  }
}

function getCachedMeshBuffer(key) {
  if (!key || !meshBufferCache.has(key)) return null;
  const buf = meshBufferCache.get(key);
  // Refresh LRU order.
  meshBufferCache.delete(key);
  meshBufferCache.set(key, buf);
  return buf;
}

function acquireTaskMeshPreviewSlot() {
  let settled = false;
  /** @type {(ok: boolean) => void} */
  let resolveFn = () => {};
  const promise = new Promise((resolve) => {
    resolveFn = resolve;
  });

  const grant = () => {
    if (settled) return;
    settled = true;
    livePreviewCount += 1;
    resolveFn(true);
  };

  if (livePreviewCount < maxLiveTaskMeshPreviews()) {
    grant();
  } else {
    previewSlotWaiters.push(grant);
  }

  return {
    promise,
    cancel() {
      if (!settled) {
        const idx = previewSlotWaiters.indexOf(grant);
        if (idx >= 0) previewSlotWaiters.splice(idx, 1);
        settled = true;
        resolveFn(false);
        return;
      }
      releaseTaskMeshPreviewSlot();
    },
  };
}

function releaseTaskMeshPreviewSlot() {
  livePreviewCount = Math.max(0, livePreviewCount - 1);
  tryGrantPreviewWaiters();
}

// When Clothing Studio becomes visible, raise the cap and drain the queue.
subscribeStudioRouteVisible(() => {
  tryGrantPreviewWaiters();
});

function findNearestOverflowRoot(el) {
  // Prefer the nearest overflow scroll parent (Completed subbar / sidebar).
  // root:null + nested overflow often never reports intersecting after layout
  // changes, which leaves thumbnails stuck on "Waiting for preview…".
  for (let node = el.parentElement; node; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    const oy = style.overflowY;
    const ox = style.overflowX;
    if (
      oy === 'auto' ||
      oy === 'scroll' ||
      oy === 'overlay' ||
      ox === 'auto' ||
      ox === 'scroll' ||
      ox === 'overlay'
    ) {
      return node;
    }
  }
  return null;
}

function rectIntersectsViewport(rect) {
  if (!rect || rect.width <= 0 || rect.height <= 0) return false;
  const vh = window.innerHeight || 0;
  const vw = window.innerWidth || 0;
  return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
}

/**
 * Compact OrbitControls GLB preview for Task Manager / Studio.
 *
 * @param {object} props
 * @param {string|null} [props.meshUrl]
 * @param {string} [props.apiEndpoint]
 * @param {boolean} [props.autoLoad3d]
 * @param {boolean} [props.showBones] Controlled bone overlay visibility
 * @param {boolean} [props.boneToggle] Show Bones checkbox
 * @param {boolean} [props.defaultShowBones]
 * @param {boolean} [props.preferPreviewGlb] Try the job's skinned preview GLB first
 *   (defaults to `boneToggle`, i.e. rigged cards)
 * @param {string} [props.className]
 * @param {string} [props.label]
 * @param {string} [props.boneSlot] Draw only this clothing slot's bones
 */
export default function TaskMeshPreview({
  meshUrl,
  apiEndpoint,
  autoLoad3d = true,
  showBones,
  boneToggle = false,
  defaultShowBones = false,
  preferPreviewGlb,
  className = '',
  label = '',
  boneSlot = '',
  fileExtension = '',
}) {
  const hostRef = useRef(null);
  const [inView, setInView] = useState(false);
  const [slotReady, setSlotReady] = useState(false);
  const [meshStatus, setMeshStatus] = useState('idle');
  const [meshError, setMeshError] = useState(null);
  const [sharedSpaceActive, setSharedSpaceActive] = useState(false);
  const [bonesOn, setBonesOn] = useState(
    typeof showBones === 'boolean' ? showBones : defaultShowBones,
  );
  const sharedSpaceKey = `studio-card:${String(meshUrl || label || 'mesh')}`;

  useEffect(() => {
    if (typeof showBones === 'boolean') {
      setBonesOn(showBones);
    }
  }, [showBones]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    // Wheel zooms the mesh. It must not scroll the card out of the pane,
    // which drops the canvas and looks like the card vanished.
    const keepWheelOnMesh = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    el.addEventListener('wheel', keepWheelOnMesh, { passive: false });
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return () => el.removeEventListener('wheel', keepWheelOnMesh);
    }

    const inStudioKeepAlive = Boolean(el.closest('.studio-route-keepalive'));
    const root = findNearestOverflowRoot(el);
    const markVisible = (visible) => {
      // Clothing Studio keep-alive must not hold WebGL while the route is hidden
      // (full-size visibility:hidden still "intersects" and starved OpenNexus).
      if (inStudioKeepAlive && !getStudioRouteVisible()) {
        setInView(false);
        return;
      }
      setInView(Boolean(visible));
    };

    // A new clothing card reflows the grid for a frame. Dropping the canvas
    // on that flicker reloads the finished meshes and they come back flipped
    // and see-through (2026-10-25). Wait before treating a card as off-screen.
    let hideTimer = 0;
    const markVisibleSettled = (visible) => {
      if (visible) {
        window.clearTimeout(hideTimer);
        markVisible(true);
        return;
      }
      // Scrolling the card list was disposing the canvas. The mesh came back
      // flipped, see-through, or stuck on "Waiting for preview…". Keep a
      // Clothing Studio canvas mounted until the studio route itself hides.
      if (inStudioKeepAlive && getStudioRouteVisible()) {
        window.clearTimeout(hideTimer);
        return;
      }
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => markVisible(false), 500);
    };
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting || e.intersectionRatio > 0);
        markVisibleSettled(hit);
      },
      { root, rootMargin: '80px', threshold: [0, 0.01, 0.05] },
    );
    io.observe(el);

    // One-shot: only thumbs already on-screen (not every row after a timer).
    if (rectIntersectsViewport(el.getBoundingClientRect())) {
      markVisible(true);
    }

    const unsubStudio = inStudioKeepAlive
      ? subscribeStudioRouteVisible((studioVisible) => {
          if (!studioVisible) {
            setInView(false);
            return;
          }
          if (rectIntersectsViewport(el.getBoundingClientRect())) {
            setInView(true);
          }
        })
      : () => {};

    return () => {
      window.clearTimeout(hideTimer);
      el.removeEventListener('wheel', keepWheelOnMesh);
      io.disconnect();
      unsubStudio();
    };
  }, []);

  // Task Manager: cap concurrent WebGL contexts (main viewport starvation).
  // Clothing Studio chips: known-good path (796ecc76 / Mage Edit era) loaded on
  // inView alone — slot queue left garment thumbs stuck on "Preview queued…".
  useEffect(() => {
    if (!inView) {
      setSlotReady(false);
      return undefined;
    }
    const el = hostRef.current;
    const inStudio =
      Boolean(el?.closest('.studio-route-keepalive')) && getStudioRouteVisible();
    if (inStudio) {
      // Restore working Clothing chip behavior — no slot wait on /studio.
      setSlotReady(true);
      return undefined;
    }
    const slot = acquireTaskMeshPreviewSlot();
    let active = true;
    slot.promise.then((ok) => {
      if (!active) return;
      setSlotReady(Boolean(ok));
    });
    return () => {
      active = false;
      setSlotReady(false);
      slot.cancel();
    };
  }, [inView]);

  const shouldLoad = Boolean(autoLoad3d && meshUrl && inView && slotReady);
  const effectiveBones = boneToggle ? bonesOn : Boolean(showBones);

  useEffect(() => {
    if (!sharedSpaceActive) return undefined;
    return () => {
      releasePicoSharedSpaceOrbit(sharedSpaceKey);
    };
  }, [sharedSpaceActive, sharedSpaceKey]);

  const activateSharedSpace = () => {
    const el = hostRef.current;
    // Clothing Studio only — do not auto-activate Task Manager thumbs on main OpenNexus.
    if (!isPicoSharedSpaceStudioHost(el) || !meshUrl) return;
    claimPicoSharedSpaceOrbit(sharedSpaceKey);
    setSharedSpaceActive(true);
    publishPicoSharedSpaceModel({
      url: meshUrl,
      source: 'clothing-studio-card',
      orbitKey: sharedSpaceKey,
      anchorRect: rectFromElement(el),
    });
  };

  return (
    <div
      ref={hostRef}
      className={`task-mesh-preview nowheel ${className}`.trim()}
      data-no-drag-scroll
      data-pico-shared-space-active={sharedSpaceActive ? '1' : undefined}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.stopPropagation();
        activateSharedSpace();
      }}
    >
      {(label || boneToggle) && (
        <div className="task-mesh-preview-toolbar">
          {label ? <span className="task-mesh-preview-label">{label}</span> : <span />}
          {boneToggle ? (
            <label className="task-mesh-preview-bone-toggle">
              <input
                type="checkbox"
                checked={bonesOn}
                onChange={(e) => setBonesOn(e.target.checked)}
              />
              Bones
            </label>
          ) : null}
        </div>
      )}
      {!meshUrl ? (
        <div className="task-mesh-preview-hint">Preview unavailable</div>
      ) : !inView ? (
        <div className="task-mesh-preview-hint">Waiting for preview…</div>
      ) : !slotReady ? (
        <div className="task-mesh-preview-hint">Preview queued…</div>
      ) : (
        <>
          <TaskMeshOrbitCanvas
            meshUrl={meshUrl}
            apiEndpoint={apiEndpoint}
            preferPreview={
              typeof preferPreviewGlb === 'boolean' ? preferPreviewGlb : Boolean(boneToggle)
            }
            fileExtension={fileExtension}
            showBones={effectiveBones}
            boneSlot={boneSlot}
            onStatus={setMeshStatus}
            onError={setMeshError}
            sharedSpaceOrbitKey={sharedSpaceActive ? sharedSpaceKey : null}
          />
          {meshStatus === 'loading' ? (
            <div className="task-mesh-preview-hint">Loading 3D…</div>
          ) : null}
          {meshError ? (
            <div className="task-mesh-preview-hint task-mesh-preview-hint--error">{meshError}</div>
          ) : null}
        </>
      )}
    </div>
  );
}

function frameObject(camera, controls, object) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return false;

  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 1e-6);
  const fov = (camera.fov * Math.PI) / 180;
  const distance = Math.max((maxDim / (2 * Math.tan(fov / 2))) * 1.45, maxDim * 0.9);
  const dir = new THREE.Vector3(1.05, 0.65, 1.15).normalize();
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(sphere.radius, maxDim * 0.5, 1e-4);
  const limits = meshPreviewViewLimits(distance, radius);
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.near = limits.near;
  camera.far = limits.far;
  controls.minDistance = limits.minDistance;
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  return radius;
}

function brightenMaterials(root) {
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      if ('envMapIntensity' in mat) mat.envMapIntensity = Math.max(mat.envMapIntensity || 0, 1);
      if ('metalness' in mat && typeof mat.metalness === 'number') {
        mat.metalness = Math.min(mat.metalness, 0.35);
      }
      if ('roughness' in mat && typeof mat.roughness === 'number') {
        mat.roughness = Math.max(mat.roughness, 0.45);
      }
      // A reloaded card was coming back inside-out, so the shell read as holes.
      if ('side' in mat) mat.side = THREE.DoubleSide;
      mat.needsUpdate = true;
    }
  });
}

function setMeshOpacity(root, opacity) {
  if (!root) return;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (mat.userData.__previewBaseOpacity == null) {
        mat.userData.__previewBaseOpacity = mat.opacity ?? 1;
        mat.userData.__previewBaseTransparent = Boolean(mat.transparent);
      }
      const base = mat.userData.__previewBaseOpacity;
      mat.transparent = opacity < 0.999 || mat.userData.__previewBaseTransparent;
      mat.opacity = base * opacity;
      mat.depthWrite = opacity > 0.85;
      mat.needsUpdate = true;
    }
  });
}

/**
 * Build orange joint spheres + bone lines (lightweight SkeletonHelper-style overlay).
 * @param {THREE.Object3D} modelRoot
 * @returns {THREE.Group|null}
 */
export function buildBoneOverlay(modelRoot, opts = {}) {
  const slot = String(opts.slot || '').trim();
  let bones = getPrimarySkeletonBones(modelRoot);
  if (slot) {
    bones = bones.filter((bone) => clothingSlotShowsBone(slot, bone?.name));
  }
  if (!bones.length) return null;

  const group = new THREE.Group();
  group.name = 'TaskMeshBoneOverlay';

  const baseRadius = Math.max(getSkeletonJointSphereRadius() * 1.4, 0.008);
  const handRadius = Math.max(getSkeletonJointSphereRadiusForBone('LeftHand') * 1.4, 0.0025);
  const bodyGeo = new THREE.SphereGeometry(baseRadius, 8, 8);
  const handGeo = new THREE.SphereGeometry(handRadius, 8, 8);
  const jointMat = new THREE.MeshBasicMaterial({
    color: 0xff8c2a,
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  });
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xffc078,
    depthTest: false,
    transparent: true,
    opacity: 0.9,
  });

  const boneSet = new Set(bones);
  const positions = new Map();
  const tmp = new THREE.Vector3();

  for (const bone of bones) {
    getBoneDisplayWorldPosition(bone, modelRoot, tmp);
    const local = modelRoot.worldToLocal(tmp.clone());
    positions.set(bone, local);

    const geo =
      getSkeletonJointSphereRadiusForBone(bone?.name) < getSkeletonJointSphereRadius()
        ? handGeo
        : bodyGeo;
    const joint = new THREE.Mesh(geo, jointMat);
    joint.position.copy(local);
    joint.renderOrder = 10;
    group.add(joint);
  }

  const linePositions = [];
  for (const bone of bones) {
    const parent = bone.parent;
    if (!parent?.isBone || !boneSet.has(parent)) continue;
    const a = positions.get(parent);
    const b = positions.get(bone);
    if (!a || !b) continue;
    linePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  if (linePositions.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const lines = new THREE.LineSegments(geo, lineMat);
    lines.renderOrder = 9;
    group.add(lines);
  }

  return group;
}

function TaskMeshOrbitCanvas({
  meshUrl,
  apiEndpoint,
  preferPreview = false,
  fileExtension = '',
  showBones,
  boneSlot = '',
  onStatus,
  onError,
  sharedSpaceOrbitKey = null,
}) {
  const mountRef = useRef(null);
  const [contextEpoch, setContextEpoch] = useState(0);
  const onStatusRef = useRef(onStatus);
  const onErrorRef = useRef(onError);
  const showBonesRef = useRef(showBones);
  const sharedOrbitKeyRef = useRef(sharedSpaceOrbitKey);
  const rootRef = useRef(null);
  const boneOverlayRef = useRef(null);
  const controlsRef = useRef(null);
  const cameraRef = useRef(null);
  onStatusRef.current = onStatus;
  onErrorRef.current = onError;
  showBonesRef.current = showBones;
  sharedOrbitKeyRef.current = sharedSpaceOrbitKey;

  const applyBonesVisibility = (root, overlay, visible) => {
    const show = Boolean(visible && overlay);
    if (overlay) overlay.visible = show;
    setMeshOpacity(root, show ? 0.35 : 1);
  };

  useEffect(() => {
    const root = rootRef.current;
    const overlay = boneOverlayRef.current;
    if (!root) return;
    applyBonesVisibility(root, overlay, showBones);
  }, [showBones]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !meshUrl) return undefined;

    let cancelled = false;
    let animationId = 0;
    let renderer = null;
    let controls = null;
    let root = null;
    let boneOverlay = null;
    let resizeObserver = null;
    let splatObjectUrl = null;
    let splatMesh = null;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x2a2a2e);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 5000);
    camera.position.set(1.6, 1.2, 1.6);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
    renderer.setClearColor(0x2a2a2e, 1);
    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    if ('toneMapping' in renderer) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
    }
    mount.appendChild(renderer.domElement);
    const onContextLost = (event) => {
      event.preventDefault();
      if (cancelled) return;
      // The next card's canvas was taking this one's context. Redraw instead of
      // leaving the frozen, flipped frame.
      setContextEpoch((n) => (n < 2 ? n + 1 : n));
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    scene.add(new THREE.AmbientLight(0xffffff, 1.15));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444466, 0.85));
    const key = new THREE.DirectionalLight(0xffffff, 1.35);
    key.position.set(2.5, 4, 2);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xaabbff, 0.55);
    fill.position.set(-2, 1, -1);
    scene.add(fill);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0, 0);
    controlsRef.current = controls;
    cameraRef.current = camera;
    let publishCardOrbit = () => {
      const key = sharedOrbitKeyRef.current;
      if (!key) return;
      const view = picoSharedSpaceOrbitFromControls(camera, controls);
      if (view) publishPicoSharedSpaceOrbit(view, key);
    };
    let viewRadius = 1;
    const syncClip = () => {
      const limits = meshPreviewViewLimits(
        camera.position.distanceTo(controls.target),
        viewRadius,
      );
      if (camera.near === limits.near && camera.far === limits.far) return;
      camera.near = limits.near;
      camera.far = limits.far;
      camera.updateProjectionMatrix();
    };
    const onControlsChange = () => {
      syncClip();
      publishCardOrbit();
    };
    controls.addEventListener('change', onControlsChange);

    const setSize = () => {
      const width = Math.max(mount.clientWidth || 0, 160);
      const height = Math.max(mount.clientHeight || 0, 160);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    };
    setSize();
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => setSize());
      resizeObserver.observe(mount);
    }

    const animate = () => {
      if (cancelled) return;
      animationId = requestAnimationFrame(animate);
      // Pause when the browser tab is backgrounded (Studio hide unmounts this canvas).
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    onStatusRef.current?.('loading');
    onErrorRef.current?.(null);

    const candidates = taskMeshCardUrlCandidates(meshUrl, { preferPreview })
      .map((u) => resolveTaskModelUrl(u, apiEndpoint))
      .filter((u, i, all) => u && all.indexOf(u) === i);
    const fetchCandidate = (abs, attempt = 0) => {
      const cached = getCachedMeshBuffer(abs);
      if (cached) return Promise.resolve({ buffer: cached, contentType: '', url: abs });
      return fetch(abs, { headers: get3daigcAuthHeaders() }).then((response) => {
        if (!response.ok) {
          if ((response.status === 504 || response.status === 502) && attempt < 1 && !cancelled) {
            return new Promise((resolve) => {
              setTimeout(resolve, 1500);
            }).then(() => fetchCandidate(abs, attempt + 1));
          }
          throw new Error(`HTTP ${response.status}`);
        }
        const type = response.headers.get('content-type') || '';
        if (type.includes('text/html')) {
          throw new Error('Mesh URL returned HTML (check API proxy)');
        }
        const bytes = Number(response.headers.get('content-length') || 0);
        // Old template-wrap VRMs are ~600MB. Pulling that into the card never finishes.
        if (bytes > TASK_MESH_CARD_MAX_BYTES) {
          try {
            response.body?.cancel?.();
          } catch {
            /* stream already closed */
          }
          const tooLarge = new Error(TASK_MESH_CARD_TOO_LARGE_MESSAGE);
          tooLarge.tooLarge = true;
          throw tooLarge;
        }
        return response.arrayBuffer().then((buffer) => {
          cacheMeshBuffer(abs, buffer);
          return { buffer, contentType: type, url: abs };
        });
      });
    };
    // Preview GLB first for rigged cards; on any failure try the next URL.
    // Report "too large" over a later HTTP error so the card says why.
    const loadBuffer = () =>
      candidates.reduce(
        (prev, abs) =>
          prev.catch((prevErr) => {
            if (cancelled) throw prevErr;
            return fetchCandidate(abs).catch((err) => {
              throw prevErr?.tooLarge ? prevErr : err;
            });
          }),
        Promise.reject(new Error('Mesh URL missing')),
      );

    loadBuffer()
      .then(async (payload) => {
        const buffer = payload?.buffer || payload;
        const contentType = payload?.contentType || '';
        const sourceUrl = payload?.url || meshUrl;
        if (!buffer || buffer.byteLength < 16) {
          throw new Error('Empty mesh download');
        }
        const format = inferPreviewMeshFormat({
          buffer,
          url: sourceUrl,
          contentType,
          fileExtension,
        });
        const parsed = await parsePreviewMeshBuffer(buffer, format);
        if (parsed.splatBuffer) {
          const blob = new Blob([parsed.splatBuffer], { type: 'application/octet-stream' });
          splatObjectUrl = URL.createObjectURL(blob);
          splatMesh = await loadSplatMesh({ renderer, scene }, splatObjectUrl, {
            orientationMode: 'none',
            fromAigc: false,
          });
          return { root: splatMesh, format: 'splat' };
        }
        return parsed;
      })
      .then((parsed) => {
        if (cancelled) return;
        root = parsed.root;
        root.name = 'task-mesh-preview';
        root.updateMatrixWorld(true);
        root.traverse((child) => {
          if (child.isSkinnedMesh && child.skeleton) {
            child.skeleton.update();
          }
        });
        brightenMaterials(root);
        scene.add(root);
        rootRef.current = root;

        boneOverlay = buildBoneOverlay(root, { slot: boneSlot });
        if (boneOverlay) {
          root.add(boneOverlay);
          boneOverlayRef.current = boneOverlay;
        }
        applyBonesVisibility(root, boneOverlay, showBonesRef.current);

        setSize();
        const radius = frameObject(camera, controls, root);
        if (!radius) {
          throw new Error('Mesh has no visible geometry');
        }
        viewRadius = radius;
        syncClip();
        onStatusRef.current?.('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        onStatusRef.current?.('error');
        onErrorRef.current?.(err?.message || 'Failed to load mesh preview');
        // Free the WebGL context so sibling cards can still render.
        try {
          cancelAnimationFrame(animationId);
          controls?.dispose();
          renderer?.dispose();
          if (renderer?.domElement?.parentNode === mount) {
            mount.removeChild(renderer.domElement);
          }
          renderer = null;
        } catch {
          /* already torn down */
        }
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(animationId);
      resizeObserver?.disconnect();
      try {
        controls?.removeEventListener?.('change', onControlsChange);
      } catch {
        /* already gone */
      }
      controls?.dispose();
      controlsRef.current = null;
      cameraRef.current = null;
      rootRef.current = null;
      boneOverlayRef.current = null;
      if (splatMesh) {
        try {
          disposeSplatMesh(splatMesh);
        } catch {
          /* already gone */
        }
        splatMesh = null;
      }
      if (splatObjectUrl) {
        URL.revokeObjectURL(splatObjectUrl);
        splatObjectUrl = null;
      }
      if (root) {
        scene.remove(root);
        root.traverse((obj) => {
          obj.geometry?.dispose?.();
          const mat = obj.material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose?.());
          else mat?.dispose?.();
        });
      }
      try {
        renderer?.domElement?.removeEventListener('webglcontextlost', onContextLost);
      } catch {
        /* already gone */
      }
      renderer?.dispose();
      if (renderer?.domElement?.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [meshUrl, apiEndpoint, preferPreview, fileExtension, boneSlot, contextEpoch]);

  useEffect(() => {
    if (!sharedSpaceOrbitKey) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const view = picoSharedSpaceOrbitFromControls(camera, controls);
    if (view) publishPicoSharedSpaceOrbit(view, sharedSpaceOrbitKey);
  }, [sharedSpaceOrbitKey]);

  return <div ref={mountRef} className="task-mesh-preview-canvas" />;
}
