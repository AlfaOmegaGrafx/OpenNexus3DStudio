/**
 * Presence viewpoint capsule — scared-ghost face (black eyes + squiggly mouth only).
 * Capsule keeps its own color; face is a transparent overlay plane.
 */
import * as THREE from 'three';

/**
 * Min horizontal metres between planted body and XR viewpoint before peers
 * see the scared-ghost capsule. Below this, body+ghost stack and look like
 * “VRM is a capsule” / flicker on mode switches.
 */
export const VIEWPOINT_SEPARATION_M = 0.35;

/**
 * @param {number[]} bodyP [x,y,z]
 * @param {number[]} viewP [x,y,z]
 * @returns {boolean}
 */
export function isViewpointSeparated(bodyP, viewP) {
  if (!Array.isArray(bodyP) || !Array.isArray(viewP) || bodyP.length < 3 || viewP.length < 3) {
    return false;
  }
  const dx = Number(viewP[0]) - Number(bodyP[0]);
  const dz = Number(viewP[2]) - Number(bodyP[2]);
  if (![dx, dz].every((n) => Number.isFinite(n))) return false;
  return dx * dx + dz * dz >= VIEWPOINT_SEPARATION_M * VIEWPOINT_SEPARATION_M;
}

/** @type {THREE.CanvasTexture|null} */
let _ghostFaceTex = null;

/**
 * Pac-Man–style frightened face: two black eye dots + wavy mouth on clear alpha.
 * @returns {THREE.CanvasTexture}
 */
export function getScaredGhostFaceTexture() {
  if (_ghostFaceTex) return _ghostFaceTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    _ghostFaceTex = new THREE.CanvasTexture(canvas);
    _ghostFaceTex.needsUpdate = true;
    return _ghostFaceTex;
  }
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = '#000000';
  const eyeY = size * 0.36;
  const eyeR = size * 0.095;
  const eyeSep = size * 0.2;
  ctx.beginPath();
  ctx.arc(size * 0.5 - eyeSep, eyeY, eyeR, 0, Math.PI * 2);
  ctx.arc(size * 0.5 + eyeSep, eyeY, eyeR, 0, Math.PI * 2);
  ctx.fill();

  // Squiggly mouth ≈ three downward scallops (scared ghost).
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(6, size * 0.048);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const mouthCy = size * 0.64;
  const mouthHalfW = size * 0.28;
  const amp = size * 0.07;
  ctx.beginPath();
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = size * 0.5 - mouthHalfW + t * mouthHalfW * 2;
    // 3 full half-cycles → three valleys
    const y = mouthCy + Math.sin(t * Math.PI * 3) * amp;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  _ghostFaceTex = new THREE.CanvasTexture(canvas);
  _ghostFaceTex.colorSpace = THREE.SRGBColorSpace;
  _ghostFaceTex.needsUpdate = true;
  return _ghostFaceTex;
}

/**
 * @param {string} id
 */
function colorForId(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return new THREE.Color().setHSL((h % 360) / 360, 0.65, 0.55);
}

/**
 * Scared-ghost capsule: colored body plus the shared face plane.
 * Body walkers and the separated viewpoint walker both use this mesh.
 * @param {THREE.Object3D} root
 * @param {string} id
 */
export function attachScaredGhostCapsule(root, id) {
  const col = colorForId(id);

  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.26, 0.95, 4, 8),
    new THREE.MeshStandardMaterial({
      color: col,
      roughness: 0.5,
      metalness: 0.05,
      emissive: col,
      emissiveIntensity: 0.4,
    }),
  );
  body.position.y = 0.85;
  body.castShadow = true;
  root.add(body);

  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.55, 0.55),
    new THREE.MeshBasicMaterial({
      map: getScaredGhostFaceTexture(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      // Unlit + slight lift so the face reads against emissive capsule body.
      toneMapped: false,
    }),
  );
  // Front of capsule (local +Z toward peers when yaw’d); sit proud of the surface.
  face.position.set(0, 1.2, 0.36);
  face.renderOrder = 2;
  face.name = 'ScaredGhostFace';
  root.add(face);
}

/**
 * Viewpoint presence capsule (peers see this at XR viewpoint walker).
 * @param {THREE.Object3D} parent
 * @param {string} id
 */
export function createViewpointGhostCapsule(parent, id) {
  const root = new THREE.Group();
  root.name = `PresenceViewpoint:${id}`;
  attachScaredGhostCapsule(root, id);
  parent.add(root);
  return root;
}

/**
 * @param {THREE.Object3D|null|undefined} viewRoot
 */
export function disposeViewpointGhostCapsule(viewRoot) {
  if (!viewRoot) return;
  viewRoot.parent?.remove(viewRoot);
  viewRoot.traverse((obj) => {
    if (obj.isMesh) {
      obj.geometry?.dispose?.();
      const mat = obj.material;
      if (mat && mat !== undefined) {
        // Keep shared ghost face texture alive for other peers.
        if (mat.map && mat.map !== _ghostFaceTex) mat.map.dispose?.();
        mat.dispose?.();
      }
    }
  });
}
