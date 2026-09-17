import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { get3daigcAuthHeaders } from '../library/taskManager.js';
import { resolveTaskModelUrl } from '../library/taskModelUrl.js';
import {
  getBoneDisplayWorldPosition,
  getPrimarySkeletonBones,
  getSkeletonJointSphereRadius,
} from '../library/rigBoneUtils.js';
import {
  getStudioRouteVisible,
  subscribeStudioRouteVisible,
} from '../library/studioRouteVisibility.js';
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
 * @param {string} [props.className]
 * @param {string} [props.label]
 */
export default function TaskMeshPreview({
  meshUrl,
  apiEndpoint,
  autoLoad3d = true,
  showBones,
  boneToggle = false,
  defaultShowBones = false,
  className = '',
  label = '',
}) {
  const hostRef = useRef(null);
  const [inView, setInView] = useState(false);
  const [slotReady, setSlotReady] = useState(false);
  const [meshStatus, setMeshStatus] = useState('idle');
  const [meshError, setMeshError] = useState(null);
  const [bonesOn, setBonesOn] = useState(
    typeof showBones === 'boolean' ? showBones : defaultShowBones,
  );

  useEffect(() => {
    if (typeof showBones === 'boolean') {
      setBonesOn(showBones);
    }
  }, [showBones]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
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

    // Stay connected: leaving the scrollport must drop inView so WebGL disposes.
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting || e.intersectionRatio > 0);
        markVisible(hit);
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

  return (
    <div
      ref={hostRef}
      className={`task-mesh-preview ${className}`.trim()}
      data-no-drag-scroll
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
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
            showBones={effectiveBones}
            onStatus={setMeshStatus}
            onError={setMeshError}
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
  camera.position.copy(center).addScaledVector(dir, distance);
  camera.near = Math.max(distance / 200, 0.001);
  camera.far = Math.max(distance * 40, maxDim * 40, 50);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  return true;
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
export function buildBoneOverlay(modelRoot) {
  const bones = getPrimarySkeletonBones(modelRoot);
  if (!bones.length) return null;

  const group = new THREE.Group();
  group.name = 'TaskMeshBoneOverlay';

  const radius = Math.max(getSkeletonJointSphereRadius() * 1.4, 0.008);
  const sphereGeo = new THREE.SphereGeometry(radius, 8, 8);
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

    const joint = new THREE.Mesh(sphereGeo, jointMat);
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

function TaskMeshOrbitCanvas({ meshUrl, apiEndpoint, showBones, onStatus, onError }) {
  const mountRef = useRef(null);
  const onStatusRef = useRef(onStatus);
  const onErrorRef = useRef(onError);
  const showBonesRef = useRef(showBones);
  const rootRef = useRef(null);
  const boneOverlayRef = useRef(null);
  onStatusRef.current = onStatus;
  onErrorRef.current = onError;
  showBonesRef.current = showBones;

  const applyBonesVisibility = (root, overlay, visible) => {
    if (overlay) overlay.visible = Boolean(visible);
    setMeshOpacity(root, visible ? 0.35 : 1);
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

    const abs = resolveTaskModelUrl(meshUrl, apiEndpoint);
    const loadBuffer = () => {
      const cached = getCachedMeshBuffer(abs);
      if (cached) return Promise.resolve(cached);
      return fetch(abs, { headers: get3daigcAuthHeaders() }).then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const type = response.headers.get('content-type') || '';
        if (type.includes('text/html')) {
          throw new Error('Mesh URL returned HTML (check API proxy)');
        }
        return response.arrayBuffer().then((buffer) => {
          cacheMeshBuffer(abs, buffer);
          return buffer;
        });
      });
    };

    loadBuffer()
      .then(
        (buffer) =>
          new Promise((resolve, reject) => {
            if (!buffer || buffer.byteLength < 16) {
              reject(new Error('Empty mesh download'));
              return;
            }
            // GLTFLoader.parse may detach/transfer the buffer — clone cached bytes.
            const parseBuf = buffer.slice(0);
            const loader = new GLTFLoader();
            loader.parse(parseBuf, '', resolve, reject);
          }),
      )
      .then((gltf) => {
        if (cancelled) return;
        root = gltf.scene;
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

        boneOverlay = buildBoneOverlay(root);
        if (boneOverlay) {
          root.add(boneOverlay);
          boneOverlayRef.current = boneOverlay;
        }
        applyBonesVisibility(root, boneOverlay, showBonesRef.current);

        setSize();
        if (!frameObject(camera, controls, root)) {
          throw new Error('Mesh has no visible geometry');
        }
        onStatusRef.current?.('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        onStatusRef.current?.('error');
        onErrorRef.current?.(err?.message || 'Failed to load mesh preview');
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(animationId);
      resizeObserver?.disconnect();
      controls?.dispose();
      rootRef.current = null;
      boneOverlayRef.current = null;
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
        renderer?.forceContextLoss?.();
      } catch {
        /* ignore */
      }
      renderer?.dispose();
      if (renderer?.domElement?.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [meshUrl, apiEndpoint]);

  return <div ref={mountRef} className="task-mesh-preview-canvas" />;
}
