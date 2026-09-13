/**
 * Head-locked tips panel for SceneManager `/` Enter VR.
 * Canvas texture on the camera (same pattern as VRExitHud) — no UIKitML / IWSDK PanelUI.
 * Does not change controller mappings.
 */
import * as THREE from './three.js';

const HUD_NAME = 'VRTipsHud';
const AUTO_HIDE_MS = 14000;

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
    'Grab: aim + trigger, or walk up + grip',
    'Drop: props settle on floor / collider',
    'Walk: left stick · Teleport: right stick back',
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
    /** @type {THREE.Mesh|null} */
    this._mesh = null;
    this._hideAt = 0;
  }

  /**
   * @param {{ hasCollider?: boolean }} [options]
   */
  show(options = {}) {
    this.hide();
    const camera = this.sceneManager?.camera;
    if (!camera || typeof document === 'undefined') return;

    const texture = createTipsTexture();
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.236), mat);
    mesh.name = HUD_NAME;
    // Lower-left — opposite the red gaze-exit HUD (lower-right).
    mesh.position.set(-0.34, -0.22, -0.55);
    mesh.renderOrder = 9999;
    camera.add(mesh);
    this._mesh = mesh;
    this._hideAt = performance.now() + AUTO_HIDE_MS;

    console.info(
      '[XR] Tips HUD shown',
      options.hasCollider ? '(world collider available)' : '(flat floor fallback)',
    );
  }

  /**
   * @param {number} [timeMs]
   */
  update(timeMs = performance.now()) {
    if (!this._mesh || !this._hideAt) return;
    if (timeMs >= this._hideAt) {
      this.hide();
    }
  }

  hide() {
    if (!this._mesh) return;
    const mesh = this._mesh;
    this._mesh = null;
    this._hideAt = 0;
    mesh.parent?.remove(mesh);
    mesh.geometry?.dispose?.();
    const mat = mesh.material;
    mat?.map?.dispose?.();
    mat?.dispose?.();
  }

  reset() {
    this.hide();
  }
}
