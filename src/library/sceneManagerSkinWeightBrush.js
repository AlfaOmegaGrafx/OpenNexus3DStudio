/**
 * Adjuster skin-weight brush.
 * Click a bone, then drag on the mesh. Painted vertices bind fully to that bone.
 * A heatmap shows the selected bone's influence.
 */
import * as THREE from './three.js';
import {
  applyWeightBrush,
  restoreVertexInfluence,
  writeHeatColors,
} from './skinWeightBrush.js';

const HISTORY_LIMIT = 30;

function collectSkinnedMeshes(root) {
  const out = [];
  root?.traverse((node) => {
    if (!node?.isSkinnedMesh || node.userData?.isSkinWeightHeat) return;
    const geom = node.geometry;
    const index = geom?.attributes?.skinIndex;
    const weight = geom?.attributes?.skinWeight;
    const position = geom?.attributes?.position;
    if (!index?.array || !weight?.array || !position) return;
    if (!node.skeleton?.bones?.length) return;
    out.push(node);
  });
  return out;
}

function resolveBoneIndex(mesh, bone) {
  if (!bone || !mesh?.skeleton?.bones) return -1;
  const bones = mesh.skeleton.bones;
  const direct = bones.indexOf(bone);
  if (direct >= 0) return direct;
  if (!bone.name) return -1;
  return bones.findIndex((entry) => entry.name === bone.name);
}

function findBone(model, boneName, sceneManager) {
  const helper = sceneManager?.boneHelpers?.find((entry) => entry.userData?.boneName === boneName);
  const fromHelper = helper?.userData?.originalBone;
  if (fromHelper?.isBone) return fromHelper;
  if (!model || !boneName) return null;
  let found = null;
  model.traverse((node) => {
    if (!found && node.isBone && node.name === boneName) found = node;
  });
  return found;
}

export function createSceneManagerSkinWeightBrush(sceneManager) {
  return new SceneManagerSkinWeightBrush(sceneManager);
}

export class SceneManagerSkinWeightBrush {
  constructor(sceneManager) {
    this.sceneManager = sceneManager;
    this.enabled = false;
    this.paintArmed = false;
    this.radius = 0.04;
    this._materialSnap = new Map();
    this._controlsBefore = true;
    this._undo = [];
    this._redo = [];
    this._stroke = null;
    this._painting = false;
    this._overlays = [];
    this._posed = new Map();
    this._cursor = null;
    this._scratch = new THREE.Vector3();
    this._onPointerDown = (event) => this._pointerDown(event);
    this._onPointerMove = (event) => this._pointerMove(event);
    this._onPointerUp = (event) => this._pointerUp(event);
    this._onBone = (payload) => {
      if (payload?.boneName) this._heatBoneName = payload.boneName;
      this.refreshHeatmap();
    };
    this._onBoneClear = () => {
      this._heatBoneName = null;
      this.refreshHeatmap();
    };
  }

  setPaintArmed(armed) {
    this.paintArmed = Boolean(armed);
    if (!this.enabled) return;
    if (this.sceneManager.controls) {
      this.sceneManager.controls.enabled = !this.paintArmed;
    }
    this.sceneManager.emit?.('skinWeightPaintArmed', { paintArmed: this.paintArmed });
  }

  setRadius(radius) {
    const n = Number(radius);
    if (!Number.isFinite(n)) return;
    this.radius = Math.min(0.25, Math.max(0.005, n));
    if (this._cursor) this._fitCursor();
  }

  canUndo() {
    return this._undo.length > 0;
  }

  canRedo() {
    return this._redo.length > 0;
  }

  enable() {
    if (this.enabled) return;
    this.enabled = true;
    const el = this._element();
    if (el) {
      el.addEventListener('pointerdown', this._onPointerDown, true);
      el.addEventListener('pointermove', this._onPointerMove, true);
    }
    window.addEventListener('pointerup', this._onPointerUp, true);
    this.sceneManager.on?.('boneSelected', this._onBone);
    this.sceneManager.on?.('boneDeselected', this._onBoneClear);
    this.sceneManager.on?.('modelLoaded', this._onBone);
    this._controlsBefore = this.sceneManager.controls?.enabled !== false;
    this._snapshotMaterials();
    if (this.sceneManager.controls) {
      this.sceneManager.controls.enabled = !this.paintArmed;
    }
    this._ensureCursor();
    this.refreshHeatmap();
    const tick = () => {
      if (!this.enabled) return;
      this._keepInfluenceVisible();
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  disable() {
    if (!this.enabled && this._overlays.length === 0) return;
    this._pointerUp();
    this.enabled = false;
    const el = this._element();
    if (el) {
      el.removeEventListener('pointerdown', this._onPointerDown, true);
      el.removeEventListener('pointermove', this._onPointerMove, true);
    }
    window.removeEventListener('pointerup', this._onPointerUp, true);
    this.sceneManager.off?.('boneSelected', this._onBone);
    this.sceneManager.off?.('boneDeselected', this._onBoneClear);
    this.sceneManager.off?.('modelLoaded', this._onBone);
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    this._removeOverlays();
    this._restoreMaterials();
    if (this.sceneManager.controls) {
      this.sceneManager.controls.enabled = this._controlsBefore !== false;
    }
    if (this._cursor) this._cursor.visible = false;
  }

  undo() {
    const stroke = this._undo.pop();
    if (!stroke) return;
    this._applyStroke(stroke, 'backward');
    this._redo.push(stroke);
    this.refreshHeatmap();
    this._emitHistory();
  }

  redo() {
    const stroke = this._redo.pop();
    if (!stroke) return;
    this._applyStroke(stroke, 'forward');
    this._undo.push(stroke);
    this.refreshHeatmap();
    this._emitHistory();
  }

  refreshHeatmap() {
    if (!this.enabled) return;
    const model = this.sceneManager.currentModel;
    const boneName = this._heatBoneName || this.sceneManager.selectedBone;
    const bone = findBone(model, boneName, this.sceneManager);
    if (!bone) {
      this._removeOverlays();
      return;
    }
    const meshes = collectSkinnedMeshes(model);
    const live = new Set(meshes);
    this._overlays = this._overlays.filter((entry) => {
      if (live.has(entry.mesh)) return true;
      this._removeHeatEntry(entry);
      return false;
    });
    for (let i = 0; i < meshes.length; i += 1) {
      const mesh = meshes[i];
      const boneIndex = resolveBoneIndex(mesh, bone);
      this._paintHeat(mesh, boneIndex);
    }
  }

  _element() {
    const sm = this.sceneManager;
    return sm?.renderer?.domElement || sm?.container || sm?.sceneHostElement || null;
  }

  _ray(event) {
    const sm = this.sceneManager;
    const host = sm?.container || sm?.sceneHostElement || sm?.renderer?.domElement;
    if (!sm?.camera || !host?.getBoundingClientRect) return null;
    if (!sm.raycaster) sm.raycaster = new THREE.Raycaster();
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const mouse = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    sm.raycaster.setFromCamera(mouse, sm.camera);
    return sm.raycaster;
  }

  _meshHit(event) {
    const raycaster = this._ray(event);
    const model = this.sceneManager.currentModel;
    if (!raycaster || !model) return null;
    const hits = raycaster.intersectObject(model, true).filter((hit) => (
      hit.object?.isSkinnedMesh
      && !hit.object.userData?.isSkinWeightHeat
      && !hit.object.userData?.isBoneHelper
    ));
    return hits[0] || null;
  }

  _boneHit(event) {
    const raycaster = this._ray(event);
    const helpers = this.sceneManager.boneHelpers;
    if (!raycaster || !helpers?.length) return false;
    return raycaster.intersectObjects(helpers, false).length > 0;
  }

  _pointerDown(event) {
    if (!this.enabled || !this.paintArmed || event.button !== 0) return;
    if (this._boneHit(event)) return;
    const hit = this._meshHit(event);
    if (!hit) {
      if (this._cursor) this._cursor.visible = false;
      return;
    }
    const bone = findBone(this.sceneManager.currentModel, this.sceneManager.selectedBone, this.sceneManager);
    if (!bone || resolveBoneIndex(hit.object, bone) < 0) return;
    event.preventDefault();
    event.stopPropagation();
    this._painting = true;
    this._stroke = new Map();
    this._cachePose(hit.object);
    this._dab(hit);
  }

  _pointerMove(event) {
    if (!this.enabled || !this.paintArmed) {
      if (this._cursor) this._cursor.visible = false;
      return;
    }
    const hit = this._meshHit(event);
    if (!hit) {
      if (this._cursor) this._cursor.visible = false;
      return;
    }
    this._moveCursor(hit.point);
    if (!this._painting) return;
    event.preventDefault();
    event.stopPropagation();
    this._dab(hit);
  }

  _pointerUp() {
    if (!this._painting) return;
    this._painting = false;
    if (this._stroke && this._stroke.size > 0) {
      this._undo.push(this._stroke);
      if (this._undo.length > HISTORY_LIMIT) this._undo.shift();
      this._redo = [];
      this._emitHistory();
    }
    this._stroke = null;
  }

  _dab(hit) {
    const mesh = hit.object;
    const bone = findBone(this.sceneManager.currentModel, this.sceneManager.selectedBone);
    const boneIndex = resolveBoneIndex(mesh, bone);
    if (boneIndex < 0) return;
    const geom = mesh.geometry;
    const indexAttr = geom.attributes.skinIndex;
    const weightAttr = geom.attributes.skinWeight;
    const stride = indexAttr.itemSize;
    const positions = this._posed.get(mesh.uuid);
    if (!positions) this._cachePose(mesh);
    const posed = this._posed.get(mesh.uuid);
    if (!posed) return;
    const changed = applyWeightBrush({
      indexArray: indexAttr.array,
      weightArray: weightAttr.array,
      positions: posed,
      hitX: hit.point.x,
      hitY: hit.point.y,
      hitZ: hit.point.z,
      radius: this.radius,
      boneIndex,
      stride,
    });
    if (changed.length === 0) return;
    for (let i = 0; i < changed.length; i += 1) {
      const snap = changed[i];
      const key = `${mesh.uuid}:${snap.vertex}`;
      if (!this._stroke.has(key)) {
        this._stroke.set(key, { mesh, stride, boneIndex, snapshot: snap });
      }
    }
    indexAttr.needsUpdate = true;
    weightAttr.needsUpdate = true;
    this._paintHeat(mesh, boneIndex);
  }

  _cachePose(mesh) {
    const position = mesh.geometry.attributes.position;
    const count = position.count;
    const posed = new Float32Array(count * 3);
    mesh.updateMatrixWorld?.(true);
    mesh.skeleton?.update?.();
    for (let i = 0; i < count; i += 1) {
      mesh.getVertexPosition(i, this._scratch);
      mesh.localToWorld(this._scratch);
      posed[i * 3] = this._scratch.x;
      posed[i * 3 + 1] = this._scratch.y;
      posed[i * 3 + 2] = this._scratch.z;
    }
    this._posed.set(mesh.uuid, posed);
  }

  _paintHeat(mesh, boneIndex) {
    let entry = this._overlays.find((item) => item.mesh === mesh);
    if (!entry) entry = this._addColor(mesh);
    if (!entry) return;
    const indexAttr = mesh.geometry.attributes.skinIndex;
    const weightAttr = mesh.geometry.attributes.skinWeight;
    writeHeatColors(
      entry.colors,
      indexAttr.array,
      weightAttr.array,
      boneIndex,
      indexAttr.itemSize,
      indexAttr.count,
    );
    entry.attribute.needsUpdate = true;
    this._showInfluenceMaterial(mesh);
  }

  _addColor(mesh) {
    const geometry = mesh.geometry;
    const count = geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    const attribute = new THREE.BufferAttribute(colors, 3);
    const previousColor = geometry.getAttribute('color') || null;
    geometry.setAttribute('color', attribute);
    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const overlay = new THREE.SkinnedMesh(geometry, material);
    overlay.name = 'skin-weight-heat';
    overlay.userData.isSkinWeightHeat = true;
    overlay.frustumCulled = false;
    overlay.renderOrder = (mesh.renderOrder || 0) + 2;
    overlay.raycast = () => {};
    overlay.bind(mesh.skeleton, mesh.bindMatrix);
    const parent = mesh.parent || this.sceneManager.scene;
    parent?.add(overlay);
    overlay.position.copy(mesh.position);
    overlay.quaternion.copy(mesh.quaternion);
    overlay.scale.copy(mesh.scale);
    const entry = { mesh, overlay, colors, attribute, previousColor };
    this._overlays.push(entry);
    return entry;
  }

  _snapshotMaterials() {
    const meshes = collectSkinnedMeshes(this.sceneManager.currentModel);
    for (let i = 0; i < meshes.length; i += 1) {
      const mats = Array.isArray(meshes[i].material) ? meshes[i].material : [meshes[i].material];
      for (let m = 0; m < mats.length; m += 1) {
        const mat = mats[m];
        if (!mat || this._materialSnap.has(mat)) continue;
        this._materialSnap.set(mat, {
          vertexColors: mat.vertexColors,
          wireframe: mat.wireframe,
          opacity: mat.opacity,
          transparent: mat.transparent,
          depthWrite: mat.depthWrite,
          color: mat.color ? mat.color.clone() : null,
        });
      }
    }
  }

  _showInfluenceMaterial(mesh) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (let m = 0; m < mats.length; m += 1) {
      const mat = mats[m];
      if (!mat) continue;
      if (!this._materialSnap.has(mat)) {
        this._materialSnap.set(mat, {
          vertexColors: mat.vertexColors,
          wireframe: mat.wireframe,
          opacity: mat.opacity,
          transparent: mat.transparent,
          depthWrite: mat.depthWrite,
          color: mat.color ? mat.color.clone() : null,
        });
      }
      mat.vertexColors = true;
      mat.wireframe = false;
      mat.opacity = 1;
      mat.transparent = false;
      mat.depthWrite = true;
      if (mat.color) mat.color.setRGB(1, 1, 1);
      mat.needsUpdate = true;
    }
  }

  _keepInfluenceVisible() {
    if (this.sceneManager.controls) {
      this.sceneManager.controls.enabled = !this.paintArmed;
    }
    if (!this._heatBoneName && !this.sceneManager.selectedBone) return;
    const meshes = collectSkinnedMeshes(this.sceneManager.currentModel);
    for (let i = 0; i < meshes.length; i += 1) this._showInfluenceMaterial(meshes[i]);
    for (let i = 0; i < this._overlays.length; i += 1) {
      const entry = this._overlays[i];
      if (!entry.overlay) continue;
      if (entry.overlay.parent !== entry.mesh.parent && entry.mesh.parent) {
        entry.mesh.parent.add(entry.overlay);
      }
      entry.overlay.position.copy(entry.mesh.position);
      entry.overlay.quaternion.copy(entry.mesh.quaternion);
      entry.overlay.scale.copy(entry.mesh.scale);
      entry.overlay.visible = true;
    }
  }

  _restoreMaterials() {
    this._materialSnap.forEach((snap, mat) => {
      mat.vertexColors = snap.vertexColors;
      mat.wireframe = snap.wireframe;
      mat.opacity = snap.opacity;
      mat.transparent = snap.transparent;
      mat.depthWrite = snap.depthWrite;
      if (snap.color && mat.color) mat.color.copy(snap.color);
      mat.needsUpdate = true;
    });
    this._materialSnap.clear();
  }

  _removeOverlays() {
    while (this._overlays.length > 0) this._removeHeatEntry(this._overlays.pop());
    this._posed.clear();
  }

  _removeHeatEntry(entry) {
    entry.overlay?.parent?.remove(entry.overlay);
    entry.overlay?.material?.dispose?.();
    if (entry.mesh.geometry.getAttribute('color') === entry.attribute) {
      if (entry.previousColor) entry.mesh.geometry.setAttribute('color', entry.previousColor);
      else entry.mesh.geometry.deleteAttribute('color');
    }
  }

  _applyStroke(stroke, direction) {
    stroke.forEach((entry) => {
      const mesh = entry.mesh;
      const indexAttr = mesh.geometry?.attributes?.skinIndex;
      const weightAttr = mesh.geometry?.attributes?.skinWeight;
      if (!indexAttr || !weightAttr) return;
      if (direction === 'backward') {
        restoreVertexInfluence(indexAttr.array, weightAttr.array, entry.snapshot, entry.stride);
      } else {
        const base = entry.snapshot.vertex * entry.stride;
        for (let k = 0; k < entry.stride; k += 1) {
          indexAttr.array[base + k] = k === 0 ? entry.boneIndex : 0;
          weightAttr.array[base + k] = k === 0 ? 1 : 0;
        }
      }
      indexAttr.needsUpdate = true;
      weightAttr.needsUpdate = true;
    });
  }

  _emitHistory() {
    this.sceneManager.emit?.('skinWeightHistoryChanged', {
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
    });
  }

  _ensureCursor() {
    if (this._cursor || !this.sceneManager.scene) return;
    const geometry = new THREE.RingGeometry(0.85, 1, 32);
    const material = new THREE.MeshBasicMaterial({
      color: 0xf4f7ff,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    const cursor = new THREE.Mesh(geometry, material);
    cursor.userData.isSkinWeightBrushCursor = true;
    cursor.raycast = () => {};
    cursor.renderOrder = 1000;
    cursor.visible = false;
    cursor.frustumCulled = false;
    this.sceneManager.scene.add(cursor);
    this._cursor = cursor;
    this._fitCursor();
  }

  _fitCursor() {
    if (!this._cursor) return;
    this._cursor.scale.setScalar(this.radius);
  }

  _moveCursor(point) {
    if (!this._cursor) return;
    this._cursor.visible = true;
    this._cursor.position.copy(point);
    const camera = this.sceneManager.camera;
    if (camera) this._cursor.lookAt(camera.position);
  }
}
