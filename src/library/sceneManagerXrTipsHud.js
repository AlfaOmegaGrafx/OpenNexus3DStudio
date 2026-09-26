/**
 * World-fixed tips panel for SceneManager `/` Enter VR.
 * Placed once in front of the entry view, then left in the scene.
 * Does not change controller mappings.
 */
import * as THREE from './three.js';

const HUD_NAME = 'VRTipsHud';
const ANCHOR_NAME = 'VRTipsHudAnchor';
const AUTO_HIDE_MS = 20000;

/**
 * @returns {THREE.CanvasTexture}
 */
function createTipsTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 288;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(18, 22, 28, 0.88)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('OpenNexus Enter VR', canvas.width / 2, 44);

  ctx.font = '22px sans-serif';
  ctx.fillStyle = 'rgba(230, 235, 240, 0.92)';
  const lines = [
    'Grab: aim and trigger',
    'Drop: props settle on floor / collider',
    'Walk: left stick · Teleport: right stick forward',
    'Left Y: menu · Left X: view · stick click: Move',
    'Exit: red panel (gaze) or Escape',
  ];
  let y = 88;
  for (const line of lines) {
    ctx.fillText(line, canvas.width / 2, y);
    y += 36;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export class SceneManagerXrTipsHud {
  /**
   * @param {import('./sceneManager.js').SceneManager} sceneManager
   */
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    /** @type {THREE.Group|null} */
    this._anchor = null;
    /** @type {THREE.Mesh|null} */
    this._mesh = null;
    this._hideAt = 0;
    this._placed = false;
    this._waitFrames = 0;
  }

  /**
   * Freeze the panel once in front of the entry view. Later headset motion
   * does not update it. Parent is the scene, same setup that was visible
   * when the panel still followed the head.
   * @returns {boolean}
   */
  _placeOnce() {
    const anchor = this._anchor;
    if (!anchor || this._placed) return this._placed;
    const scene = this.sceneManager?.scene;
    const xr = this.sceneManager?.renderer?.xr;
    const source = xr?.isPresenting ? xr.getCamera?.() : this.sceneManager?.camera;
    if (!scene || !source) return false;

    const poseReady = source.position.lengthSq() >= 0.01;
    const alignPending = !!this.sceneManager?.xrInteraction?._viewportAlignPending;
    if (!poseReady || alignPending) {
      this._waitFrames += 1;
      if (this._waitFrames < 90 || !poseReady) return false;
    }

    if (anchor.parent !== scene) scene.add(anchor);
    anchor.position.copy(source.position);
    anchor.quaternion.copy(source.quaternion);
    anchor.updateMatrixWorld(true);
    const rig = this.sceneManager?.xrLocomotionRig;
    if (rig) {
      rig.updateMatrixWorld(true);
      rig.attach(anchor);
    }
    this._placed = true;
    this._hideAt = performance.now() + AUTO_HIDE_MS;
    console.info(
      '[XR] Tips panel placed',
      anchor.position.x.toFixed(2),
      anchor.position.y.toFixed(2),
      anchor.position.z.toFixed(2),
    );
    return true;
  }

  /**
   * @param {{ hasCollider?: boolean }} [options]
   */
  show(options = {}) {
    this.hide();
    const scene = this.sceneManager?.scene;
    if (!scene || typeof document === 'undefined') return;

    const texture = createTipsTexture();
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.236), mat);
    mesh.name = HUD_NAME;
    mesh.frustumCulled = false;
    mesh.position.set(-0.28, -0.16, -0.7);
    mesh.renderOrder = 9999;

    const anchor = new THREE.Group();
    anchor.name = ANCHOR_NAME;
    anchor.add(mesh);
    scene.add(anchor);
    this._anchor = anchor;
    this._mesh = mesh;
    this._placed = false;
    this._waitFrames = 0;
    this._hideAt = 0;
    this._placeOnce();

    console.info(
      '[XR] Tips HUD shown',
      options.hasCollider ? '(world collider available)' : '(flat floor fallback)',
    );
  }

  /**
   * @param {number} [timeMs]
   */
  update() {
    if (!this._mesh) return;
    if (!this._placed) this._placeOnce();
    if (this._hideAt && performance.now() >= this._hideAt) {
      this.hide();
    }
  }

  hide() {
    if (!this._mesh && !this._anchor) return;
    const mesh = this._mesh;
    const anchor = this._anchor;
    this._mesh = null;
    this._anchor = null;
    this._hideAt = 0;
    this._placed = false;
    this._waitFrames = 0;
    anchor?.parent?.remove(anchor);
    mesh?.geometry?.dispose?.();
    const mat = mesh?.material;
    mat?.map?.dispose?.();
    mat?.dispose?.();
  }

  reset() {
    this.hide();
  }
}
