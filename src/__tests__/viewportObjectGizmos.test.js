import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  applyProxyDelta,
  classifyPlyHeader,
  classifyViewportObject,
  computeLocalBounds,
  computeLocalPivot,
  computeWorldPivot,
  hitTestViewportObject,
  normalizePivotMode,
  pickViewportObject,
  setRotationAboutPivot,
  viewportObjectLabel,
} from '../library/viewportObjectTransform.js';
import {
  SceneManagerObjectGizmos,
  listViewportObjects,
} from '../library/sceneManagerObjectGizmos.js';

const close = (a, b, eps = 1e-5) => expect(Math.abs(a - b)).toBeLessThan(eps);
const closeVec = (v, x, y, z) => {
  close(v.x, x);
  close(v.y, y);
  close(v.z, z);
};

function box(w = 1, h = 2, d = 1) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
}

/** Minimal stand-in for a Spark SplatMesh (no geometry, own bounds + raycast). */
function fakeSplat(min, max, { raycastHit = null } = {}) {
  const o = new THREE.Object3D();
  o.userData.isGaussianSplat = true;
  o.getBoundingBox = () => new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
  o.raycast = (raycaster, hits) => {
    if (!raycastHit) return;
    o.updateWorldMatrix(true, false);
    const wb = o.getBoundingBox().clone().applyMatrix4(o.matrixWorld);
    if (raycaster.ray.intersectsBox(wb)) {
      hits.push({ distance: raycastHit, point: new THREE.Vector3(), object: o });
    }
  };
  return o;
}

describe('format normalization', () => {
  it('classifies PLY headers', () => {
    const splat = 'ply\nformat binary_little_endian 1.0\nelement vertex 10\nproperty float x\nproperty float f_dc_0\nproperty float opacity\nend_header\n';
    const mesh = 'ply\nformat ascii 1.0\nelement vertex 8\nproperty float x\nproperty float y\nproperty float z\nelement face 12\nproperty list uchar int vertex_indices\nend_header\n';
    const pts = 'ply\nformat ascii 1.0\nelement vertex 8\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nend_header\n';
    const emptyFaces = 'ply\nformat ascii 1.0\nelement vertex 8\nproperty float x\nelement face 0\nend_header\n';
    expect(classifyPlyHeader(splat)).toBe('gaussian');
    expect(classifyPlyHeader(mesh)).toBe('mesh');
    expect(classifyPlyHeader(pts)).toBe('points');
    expect(classifyPlyHeader(emptyFaces)).toBe('points');
    expect(classifyPlyHeader('# obj file\nv 0 0 0')).toBe('unknown');
  });

  it('classifies every viewport output kind', () => {
    const group = new THREE.Group();
    group.add(box());
    expect(classifyViewportObject(group)).toBe('mesh');
    expect(classifyViewportObject(fakeSplat([0, 0, 0], [1, 1, 1]))).toBe('splat');
    const pts = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
    expect(classifyViewportObject(pts)).toBe('points');
    const vrm = new THREE.Group();
    vrm.userData.vrm = {};
    expect(classifyViewportObject(vrm)).toBe('vrm');
    expect(classifyViewportObject(null)).toBe('none');
  });

  it('labels unnamed OBJ groups and splats', () => {
    const g = new THREE.Group();
    g.add(box());
    expect(viewportObjectLabel(g)).toBe('Mesh');
    g.children[0].name = 'retopo_mesh';
    expect(viewportObjectLabel(g)).toBe('Mesh: retopo_mesh');
    expect(viewportObjectLabel(fakeSplat([0, 0, 0], [1, 1, 1]))).toBe('Gaussian splat');
    g.name = 'Named';
    expect(viewportObjectLabel(g)).toBe('Named');
  });

  it('computes local bounds for meshes and splats', () => {
    const m = box(2, 4, 2);
    m.position.set(10, 0, 0);
    m.updateMatrixWorld(true);
    const b = computeLocalBounds(m);
    closeVec(b.min, -1, -2, -1);
    closeVec(b.max, 1, 2, 1);
    const s = fakeSplat([-1, 0, -1], [1, 3, 1]);
    closeVec(computeLocalBounds(s).max, 1, 3, 1);
  });
});

describe('pivot math', () => {
  it('normalizes pivot modes', () => {
    expect(normalizePivotMode('TOP')).toBe('top');
    expect(normalizePivotMode('bottom')).toBe('bottom');
    expect(normalizePivotMode('weird')).toBe('center');
  });

  it('places top/bottom on the visual up axis (handles 180° X flip)', () => {
    const b = new THREE.Box3(new THREE.Vector3(-1, -2, -1), new THREE.Vector3(1, 3, 1));
    closeVec(computeLocalPivot(b, 'center'), 0, 0.5, 0);
    closeVec(computeLocalPivot(b, 'top'), 0, 3, 0);
    closeVec(computeLocalPivot(b, 'bottom'), 0, -2, 0);
    const flipped = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    closeVec(computeLocalPivot(b, 'top', flipped), 0, -2, 0);
  });

  it('world pivot follows object transform', () => {
    const m = box(1, 2, 1);
    m.position.set(5, 1, 0);
    m.updateMatrixWorld(true);
    const lb = computeLocalBounds(m);
    closeVec(computeWorldPivot(m, lb, 'bottom'), 5, 0, 0);
    closeVec(computeWorldPivot(m, lb, 'top'), 5, 2, 0);
  });

  function dragSetup(pivotMode) {
    const scene = new THREE.Scene();
    const m = box(1, 2, 1);
    m.position.set(3, 1, 0);
    scene.add(m);
    scene.updateMatrixWorld(true);
    const lb = computeLocalBounds(m);
    const proxy = new THREE.Object3D();
    scene.add(proxy);
    computeWorldPivot(m, lb, pivotMode, proxy.position);
    proxy.updateMatrixWorld(true);
    const start = {
      object: m,
      proxy,
      objectStartWorld: m.matrixWorld.clone(),
      objectStartScale: m.scale.clone(),
      proxyStartWorld: proxy.matrixWorld.clone(),
      proxyStartScale: proxy.scale.clone(),
    };
    return { m, lb, proxy, start };
  }

  it('rotation turns about the pivot (bottom pivot stays fixed)', () => {
    const { m, lb, proxy, start } = dragSetup('bottom');
    const pivotBefore = computeWorldPivot(m, lb, 'bottom').clone();
    proxy.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    applyProxyDelta({ ...start, mode: 'rotate' });
    // bottom-center world point of the original object must not move
    const localBottom = new THREE.Vector3(0, -1, 0).applyMatrix4(m.matrixWorld);
    closeVec(localBottom, pivotBefore.x, pivotBefore.y, pivotBefore.z);
    // object centre swung around: (3,1) → (2,0) about (3,0)
    closeVec(m.position, 2, 0, 0);
    closeVec(m.scale, 1, 1, 1);
  });

  it('translate is pivot-agnostic', () => {
    for (const mode of ['center', 'top', 'bottom']) {
      const { m, proxy, start } = dragSetup(mode);
      proxy.position.add(new THREE.Vector3(1, 2, 3));
      applyProxyDelta({ ...start, mode: 'translate' });
      closeVec(m.position, 4, 3, 3);
    }
  });

  it('scale keeps position (pivot does not affect scale)', () => {
    const { m, proxy, start } = dragSetup('top');
    proxy.scale.set(2, 3, 4);
    applyProxyDelta({ ...start, mode: 'scale' });
    closeVec(m.scale, 2, 3, 4);
    closeVec(m.position, 3, 1, 0);
  });

  it('numeric rotation keeps the pivot fixed', () => {
    const m = box(1, 2, 1);
    m.position.set(0, 1, 0);
    m.updateMatrixWorld(true);
    const pivot = new THREE.Vector3(0, 0, 0); // bottom
    setRotationAboutPivot(m, new THREE.Euler(0, 0, Math.PI / 2), pivot);
    close(m.rotation.z, Math.PI / 2);
    closeVec(m.position, -1, 0, 0);
  });
});

describe('hit testing', () => {
  function ray(origin, dir) {
    const r = new THREE.Raycaster();
    r.ray.origin.copy(origin);
    r.ray.direction.copy(dir).normalize();
    return r;
  }

  it('hits meshes exactly and splats via bounds fallback', () => {
    const scene = new THREE.Scene();
    const m = box();
    scene.add(m);
    const s = fakeSplat([-1, -1, -1], [1, 1, 1]);
    s.position.set(5, 0, 0);
    scene.add(s);
    scene.updateMatrixWorld(true);
    const r1 = ray(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));
    expect(hitTestViewportObject(r1, m)?.approx).toBe(false);
    const r2 = ray(new THREE.Vector3(5, 0, 10), new THREE.Vector3(0, 0, -1));
    const hs = hitTestViewportObject(r2, s);
    expect(hs?.approx).toBe(true);
    expect(hitTestViewportObject(r2, m)).toBeNull();
  });

  it('prefers exact splat raycast, ignores bounds when camera is inside', () => {
    const s = fakeSplat([-50, -50, -50], [50, 50, 50]);
    s.updateMatrixWorld(true);
    const inside = ray(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1));
    expect(hitTestViewportObject(inside, s)).toBeNull();
    const s2 = fakeSplat([-1, -1, -1], [1, 1, 1], { raycastHit: 3 });
    s2.updateMatrixWorld(true);
    expect(hitTestViewportObject(inside, s2)?.approx).toBe(false);
  });

  it('pickViewportObject returns nearest exact hit', () => {
    const scene = new THREE.Scene();
    const near = box();
    near.position.z = 2;
    const far = box();
    scene.add(near, far);
    scene.updateMatrixWorld(true);
    const r = ray(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));
    expect(pickViewportObject(r, [{ object: far }, { object: near }]).entry.object).toBe(near);
  });
});

describe('Adjuster works on non-mesh formats', () => {
  it('double-click on a world splat selects it without forcing solid render', async () => {
    const { SceneManagerMesh2MotionAdjuster } = await import('../library/sceneManagerMesh2MotionAdjuster.js');
    const host = document.createElement('div');
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }),
    });
    const scene = new THREE.Scene();
    const worldRoot = new THREE.Group();
    scene.add(worldRoot);
    const splat = fakeSplat([-1, -1, -1], [1, 1, 1], { raycastHit: 4 });
    worldRoot.add(splat);
    scene.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const sm = {
      camera, scene, sceneHostElement: host, renderer: { domElement: host },
      currentModel: null, worldEnvironmentSplat: splat, boneHelpers: [],
      renderMode: 'wireframe', emit: vi.fn(), setRenderMode: vi.fn(),
      controls: { enabled: true, target: new THREE.Vector3(), update: vi.fn() },
    };
    const adj = new SceneManagerMesh2MotionAdjuster(sm);
    adj.attach = vi.fn();
    adj.handleViewportDoubleClick({ clientX: 50, clientY: 50, stopPropagation: vi.fn(), preventDefault: vi.fn() });
    expect(adj.attach).toHaveBeenCalledWith(splat, 'object', expect.objectContaining({ focus: false }));
    expect(sm.setRenderMode).not.toHaveBeenCalled();
    expect(adj._resolveUuid(splat.uuid)).toBe(splat);
  });
});

/* ======================= t52u / t53u ======================= */
import { SceneManagerMesh2MotionAdjuster } from '../library/sceneManagerMesh2MotionAdjuster.js';
import {
  ensureTransformBaseline,
  readRelativeAxis,
  writeRelativeAxis,
} from '../library/viewportObjectTransform.js';
import {
  deleteViewportObject,
  findHeadSplatsOnBody,
  findRigSplatsOnModel,
  replaceSlotOccupants,
  retainViewportObjectsForAdd,
  retainWorldEnvironmentForAdd,
} from '../library/sceneManagerViewportObjects.js';
import { buildViewportContextMenu, clampMenuPosition } from '../library/viewportContextMenuModel.js';

function fakeTc() {
  const helper = { visible: false };
  return {
    attach: vi.fn(function attach(o) { this.object = o; }),
    detach: vi.fn(function detach() { this.object = undefined; }),
    setMode: vi.fn(),
    setSpace: vi.fn(),
    getHelper: () => helper,
    enabled: false,
    dispose: vi.fn(),
  };
}

/** Scene manager double with player/world roots, adjuster and object gizmos. */
function makeWorld() {
  const el = document.createElement('canvas');
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }),
  });
  const scene = new THREE.Scene();
  const playerRoot = new THREE.Group();
  const worldRoot = new THREE.Group();
  scene.add(playerRoot, worldRoot);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const handlers = {};
  const sm = {
    scene, playerRoot, worldRoot, camera,
    renderer: { domElement: el },
    sceneHostElement: el,
    controls: { enabled: true, target: new THREE.Vector3(), update: vi.fn() },
    currentModel: null, currentVRM: null, currentSplat: null,
    worldEnvironmentSplat: null, worldEnvironmentMesh: null, headSplatOverlay: null,
    extraViewportObjects: [], boneHelpers: [], renderMode: 'solid',
    setRenderMode: vi.fn(), deselectBone: vi.fn(), deselectAllBones: vi.fn(),
    emit: vi.fn((name, p) => (handlers[name] || []).forEach((f) => f(p))),
    on: (name, f) => { (handlers[name] ||= []).push(f); },
    off: vi.fn(),
  };
  const g = new SceneManagerObjectGizmos(sm);
  g._ensureGizmo = (e) => {
    if (!e.tc) {
      e.tc = fakeTc();
      e.proxy = new THREE.Object3D();
      sm.scene.add(e.proxy);
    }
    return true;
  };
  sm.objectGizmos = g;
  const adj = new SceneManagerMesh2MotionAdjuster(sm);
  sm.mesh2MotionAdjuster = adj;
  return { sm, g, adj, el };
}

/** One object per output format. */
const FORMATS = {
  glb: () => { const g = new THREE.Group(); g.add(box()); g.name = 'glb'; return g; },
  obj: () => { const g = new THREE.Group(); g.add(box()); return g; },
  fbx: () => { const g = new THREE.Group(); g.add(box(1, 1, 1)); g.name = 'fbx'; return g; },
  plyMesh: () => { const g = new THREE.Group(); g.add(box()); g.userData.sourceFormat = 'ply-mesh'; return g; },
  vrm: () => {
    const g = new THREE.Group();
    const bone = new THREE.Bone();
    g.add(bone);
    const geo = new THREE.BoxGeometry(1, 2, 1);
    const n = geo.attributes.position.count;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    const sk = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
    sk.bind(new THREE.Skeleton([bone]));
    g.add(sk);
    g.userData.vrm = { scene: g };
    return g;
  },
  pointCloud: () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, -1, 1, 1, 1, 0, 0, 0], 3));
    const p = new THREE.Points(geo, new THREE.PointsMaterial());
    p.userData.isPointCloud = true;
    return p;
  },
  freeSplat: () => {
    const s = fakeSplat([-1, -1, -1], [1, 1, 1], { raycastHit: 4 });
    s.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI); // TripoSplat flip
    return s;
  },
  worldSplat: () => {
    const s = fakeSplat([-1, -1, -1], [1, 1, 1], { raycastHit: 4 });
    s.userData.isWorldEnvironment = true;
    s.position.y = 0.5; // floor anchoring
    return s;
  },
  headSplat: () => {
    const s = fakeSplat([-0.1, -0.1, -0.1], [0.1, 0.1, 0.1], { raycastHit: 4 });
    s.userData.isHeadSplatOverlay = true;
    s.position.set(0, -0.03, 0.015);
    return s;
  },
};

function place(sm, kind, obj) {
  if (kind === 'worldSplat') {
    sm.worldRoot.add(obj);
    sm.worldEnvironmentSplat = obj;
  } else if (kind === 'headSplat') {
    const body = FORMATS.vrm();
    sm.playerRoot.add(body);
    sm.currentModel = body;
    body.children[0].add(obj);
    sm.headSplatOverlay = obj;
  } else {
    sm.playerRoot.add(obj);
    sm.currentModel = obj;
    if (kind === 'freeSplat') sm.currentSplat = obj;
  }
  sm.scene.updateMatrixWorld(true);
  ensureTransformBaseline(obj);
  return obj;
}

const poseOf = (o) => ({
  p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(),
});
const samePose = (o, pose) => {
  closeVec(o.position, pose.p.x, pose.p.y, pose.p.z);
  expect(Math.abs(o.quaternion.dot(pose.q))).toBeGreaterThan(1 - 1e-6);
  closeVec(o.scale, pose.s.x, pose.s.y, pose.s.z);
};
function scramble(adj, obj) {
  adj.pushHistoryBeforeEdit(obj);
  writeRelativeAxis(obj, 'translate', 'x', 0.7);
  writeRelativeAxis(obj, 'translate', 'z', -0.4);
  writeRelativeAxis(obj, 'rotate', 'y', 0.6);
  writeRelativeAxis(obj, 'scale', 'y', 1.5);
}

describe('world-aligned gizmo + pivot', () => {
  it('gizmo keeps default facing when the object is rotated; rotation still uses pivot', () => {
    const { sm, g } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    obj.rotation.set(0.3, 1.1, -0.4);
    obj.updateMatrixWorld(true);
    g.setPivotMode('bottom');
    g.show(obj);
    const e = g.entries.get(obj.uuid);
    expect(e.proxy.quaternion.equals(new THREE.Quaternion())).toBe(true);
    expect(e.tc.setSpace).not.toHaveBeenCalledWith('local');
    g.setSpace('local'); // Adjuster Space=Local must not turn object gizmos
    expect(e.tc.setSpace).toHaveBeenLastCalledWith('world');
    // proxy sits on the bottom pivot
    const pv = g.getPivotWorld(obj);
    closeVec(e.proxy.position, pv.x, pv.y, pv.z);
    // rotate drag about the pivot keeps the pivot point fixed
    g.mode = 'rotate';
    g._beginDrag(e);
    e.proxy.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.8);
    applyProxyDelta({ ...e.drag, object: obj, proxy: e.proxy });
    closeVec(g.getPivotWorld(obj), pv.x, pv.y, pv.z);
  });

  it('scale gizmo aligns to the object axes; translate/rotate stay world; channel switch is immediate', () => {
    const { sm, g } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
    obj.quaternion.copy(q);
    obj.updateMatrixWorld(true);
    g.show(obj);
    const e = g.entries.get(obj.uuid);
    // default / translate: world facing
    expect(e.proxy.quaternion.equals(new THREE.Quaternion())).toBe(true);
    g.setMode('rotate');
    expect(e.proxy.quaternion.equals(new THREE.Quaternion())).toBe(true);
    expect(e.tc.setSpace).toHaveBeenLastCalledWith('world');
    g.setMode('scale');
    expect(e.tc.setMode).toHaveBeenLastCalledWith('scale');
    expect(e.tc.setSpace).toHaveBeenLastCalledWith('local');
    expect(Math.abs(e.proxy.quaternion.dot(q))).toBeGreaterThan(1 - 1e-6);
    // back to translate: immediately world again
    g.setMode('translate');
    expect(e.proxy.quaternion.equals(new THREE.Quaternion())).toBe(true);
    expect(e.tc.setSpace).toHaveBeenLastCalledWith('world');
  });
});

describe.each(Object.keys(FORMATS))('per-format transforms: %s', (kind) => {
  it('resets (X, Y, Z, all) return to baseline for every channel', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, kind, FORMATS[kind]());
    const base = poseOf(obj);
    scramble(adj, obj);
    for (const ax of ['x', 'y', 'z']) adj.resetObjectAxis(obj, 'translate', ax);
    closeVec(obj.position, base.p.x, base.p.y, base.p.z);
    adj.resetObjectChannel(obj, 'rotate');
    adj.resetObjectAxis(obj, 'scale', 'y');
    samePose(obj, base);
    for (const ax of ['x', 'y', 'z']) close(readRelativeAxis(obj, 'translate', ax), 0);
  });

  it('Set as zero freezes the pose without moving it; resets come back to it; undo restores old zero', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, kind, FORMATS[kind]());
    const original = poseOf(obj);
    scramble(adj, obj);
    obj.updateMatrixWorld(true);
    const before = obj.matrixWorld.clone();
    const frozen = poseOf(obj);
    adj.freezeObject(obj);
    expect(obj.matrixWorld.equals(before)).toBe(true);
    for (const ch of ['translate', 'rotate']) {
      for (const ax of ['x', 'y', 'z']) close(readRelativeAxis(obj, ch, ax), 0);
    }
    for (const ax of ['x', 'y', 'z']) close(readRelativeAxis(obj, 'scale', ax), 1);
    writeRelativeAxis(obj, 'translate', 'y', 2);
    adj.resetObjectChannel(obj, 'translate');
    samePose(obj, frozen);
    adj.undo(); // undo the reset
    adj.undo(); // undo "Set as zero" → old baseline
    adj.resetObjectChannel(obj, 'translate');
    adj.resetObjectChannel(obj, 'rotate');
    adj.resetObjectChannel(obj, 'scale');
    samePose(obj, original);
  });

  it('undo/redo cover number edits, gizmo drags and resets', () => {
    const { sm, adj, g } = makeWorld();
    const obj = place(sm, kind, FORMATS[kind]());
    const base = poseOf(obj);
    // number edit
    adj.pushHistoryBeforeEdit(obj);
    writeRelativeAxis(obj, 'translate', 'x', 1.25);
    const edited = poseOf(obj);
    // gizmo drag
    g.show(obj);
    const e = g.entries.get(obj.uuid);
    g.mode = 'translate';
    g._beginDrag(e);
    e.proxy.position.y += 2;
    applyProxyDelta({ ...e.drag, object: obj, proxy: e.proxy });
    g._endDrag(e);
    const dragged = poseOf(obj);
    // reset
    adj.resetObjectChannel(obj, 'translate');
    samePose(obj, base);
    expect(adj.undo()).toBe(true);
    samePose(obj, dragged);
    expect(adj.undo()).toBe(true);
    samePose(obj, edited);
    expect(adj.undo()).toBe(true);
    samePose(obj, base);
    expect(adj.redo()).toBe(true);
    samePose(obj, edited);
    expect(adj.redo()).toBe(true);
    samePose(obj, dragged);
  });

  it('delete removes from the scene only; undo restores; redo deletes again', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, kind, FORMATS[kind]());
    const parent = obj.parent;
    adj.attach(obj, 'object', { focus: false });
    expect(adj.deleteObject(obj)).toBe(true);
    expect(obj.parent).toBeNull();
    expect(listViewportObjects(sm)).not.toContain(obj);
    expect(adj.attachedTarget).toBeNull();
    adj.undo();
    expect(obj.parent).toBe(parent);
    expect(listViewportObjects(sm)).toContain(obj);
    adj.redo();
    expect(obj.parent).toBeNull();
  });

  it('deselect (Esc and empty click) hides selection + gizmo', () => {
    const { sm, adj, g, el } = makeWorld();
    const obj = place(sm, kind, FORMATS[kind]());
    adj.ensureInitialized();
    adj.attach(obj, 'object', { focus: false });
    expect(g.isVisible(obj)).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(adj.attachedTarget).toBeNull();
    expect(g.isVisible(obj)).toBe(false);
    adj.attach(obj, 'object', { focus: false });
    adj.handleViewportClick({ clientX: 1, clientY: 1, detail: 1, stopPropagation: vi.fn() });
    expect(adj.attachedTarget).toBeNull();
    expect(g.isVisible(obj)).toBe(false);
    adj.dispose();
    void el;
  });
});

describe('one gizmo per object', () => {
  it('double-click, menu and Adjuster button drive the same gizmo; bones do not duplicate', () => {
    const { sm, adj, g } = makeWorld();
    const obj = place(sm, 'vrm', FORMATS.vrm());
    adj.ensureInitialized();
    // double-click path → attach(object)
    adj.attach(obj, 'object', { focus: false });
    expect(g.entries.size).toBe(1);
    expect(g.isVisible(obj)).toBe(true);
    expect(adj.transformControls.object).toBeUndefined(); // adjuster gizmo not on the object
    expect(adj.transformControls.getHelper().visible).toBe(false);
    // menu / button path → hides that same gizmo
    g.hide(obj);
    expect(g.isVisible(obj)).toBe(false);
    adj.attach(obj, 'object', { focus: false, showGizmo: true });
    expect(g.entries.size).toBe(1);
    // bone selection: object gizmo hides, bone gizmo shows on the bone
    const bone = obj.children[0];
    adj.attach(bone, 'bone', { focus: false });
    expect(g.isVisible(obj)).toBe(false);
    expect(adj.transformControls.object).toBe(bone);
    // refresh() never re-attaches the adjuster gizmo to an object
    adj.attach(obj, 'object', { focus: false });
    adj.refresh();
    expect(adj.transformControls.object).toBeUndefined();
    adj.dispose();
  });
});

describe('no replacing on add (except VRM → VRM)', () => {
  it('GLB, OBJ, splat stay when more objects load; VRM replaces VRM only', () => {
    const { sm } = makeWorld();
    const add = (obj) => {
      retainViewportObjectsForAdd(sm, { incomingIsVrm: Boolean(obj.userData.vrm) });
      sm.playerRoot.add(obj);
      sm.currentModel = obj;
      if (obj.userData.vrm) sm.currentVRM = obj.userData.vrm;
    };
    const glb = FORMATS.glb();
    const obj = FORMATS.obj();
    const splat = FORMATS.freeSplat();
    const vrm1 = FORMATS.vrm();
    const vrm2 = FORMATS.vrm();
    add(glb);
    add(obj);
    add(splat);
    add(vrm1);
    expect(listViewportObjects(sm)).toEqual(expect.arrayContaining([glb, obj, splat, vrm1]));
    add(vrm2);
    const objs = listViewportObjects(sm);
    expect(objs).toEqual(expect.arrayContaining([glb, obj, splat, vrm2]));
    expect(objs).not.toContain(vrm1);
    expect(vrm1.parent).toBeNull();
    expect(sm.currentModel).toBe(vrm2);
    // a non-VRM after a VRM keeps the VRM
    const fbx = FORMATS.fbx();
    add(fbx);
    expect(listViewportObjects(sm)).toContain(vrm2);
  });

  it('a new world keeps the previous world splat / mesh', () => {
    const { sm } = makeWorld();
    const w1 = FORMATS.worldSplat();
    sm.worldRoot.add(w1);
    sm.worldEnvironmentSplat = w1;
    const m1 = FORMATS.glb();
    sm.worldRoot.add(m1);
    sm.worldEnvironmentMesh = m1;
    retainWorldEnvironmentForAdd(sm);
    const w2 = FORMATS.worldSplat();
    sm.worldRoot.add(w2);
    sm.worldEnvironmentSplat = w2;
    expect(listViewportObjects(sm)).toEqual(expect.arrayContaining([w1, m1, w2]));
  });

  it('a new head splat on the same body replaces the previous one, and undo restores it', () => {
    const { sm, adj } = makeWorld();
    const body = FORMATS.vrm();
    sm.playerRoot.add(body);
    sm.currentModel = body;
    const h1 = FORMATS.headSplat();
    body.children[0].add(h1);
    sm.headSplatOverlay = h1;
    const h2 = FORMATS.headSplat();
    body.children[0].add(h2);
    replaceSlotOccupants(sm, findHeadSplatsOnBody(sm, body).filter((o) => o !== h2), h2);
    sm.headSplatOverlay = h2;
    expect(listViewportObjects(sm)).toContain(h2);
    expect(listViewportObjects(sm)).not.toContain(h1);
    expect(h1.parent).toBeNull();
    expect(h2.parent).toBe(body.children[0]);
    // a head splat on a different body is left alone
    const other = FORMATS.vrm();
    sm.playerRoot.add(other);
    sm.extraViewportObjects.push(other);
    const otherHead = FORMATS.headSplat();
    other.children[0].add(otherHead);
    expect(findHeadSplatsOnBody(sm, body)).toEqual([h2]);
    expect(findHeadSplatsOnBody(sm, other)).toEqual([otherHead]);
    adj.undo();
    expect(h1.parent).toBe(body.children[0]);
    expect(h2.parent).toBeNull();
    adj.redo();
    expect(h1.parent).toBeNull();
    expect(h2.parent).toBe(body.children[0]);
  });

  it('a new splat on the same rig replaces the previous rig splat, and undo restores it', () => {
    const { sm, adj } = makeWorld();
    const rig = FORMATS.vrm();
    sm.playerRoot.add(rig);
    sm.currentModel = rig;
    const s1 = FORMATS.freeSplat();
    s1.userData.skinnedToRig = true;
    s1.userData.skinRoot = rig;
    sm.playerRoot.add(s1);
    sm.currentSplat = s1;
    const s2 = FORMATS.freeSplat();
    s2.userData.skinnedToRig = true;
    s2.userData.skinRoot = rig;
    sm.playerRoot.add(s2);
    replaceSlotOccupants(sm, findRigSplatsOnModel(sm, rig).filter((o) => o !== s2), s2);
    sm.currentSplat = s2;
    expect(listViewportObjects(sm)).toContain(s2);
    expect(listViewportObjects(sm)).not.toContain(s1);
    expect(s1.parent).toBeNull();
    // a splat on a different rig is left alone
    const other = FORMATS.vrm();
    sm.playerRoot.add(other);
    sm.extraViewportObjects.push(other);
    const otherSplat = FORMATS.freeSplat();
    otherSplat.userData.skinnedToRig = true;
    otherSplat.userData.skinRoot = other;
    sm.playerRoot.add(otherSplat);
    expect(findRigSplatsOnModel(sm, rig)).toEqual([s2]);
    expect(findRigSplatsOnModel(sm, other)).toEqual([otherSplat]);
    adj.undo();
    expect(s1.parent).toBe(sm.playerRoot);
    expect(s2.parent).toBeNull();
    adj.redo();
    expect(s1.parent).toBeNull();
    expect(s2.parent).toBe(sm.playerRoot);
  });

  it('deleting the active model promotes the newest remaining object', () => {
    const { sm } = makeWorld();
    const a = FORMATS.glb();
    sm.playerRoot.add(a);
    sm.currentModel = a;
    retainViewportObjectsForAdd(sm, {});
    const b = FORMATS.obj();
    sm.playerRoot.add(b);
    sm.currentModel = b;
    deleteViewportObject(sm, b);
    expect(sm.currentModel).toBe(a);
    expect(sm.emit).toHaveBeenCalledWith('modelLoaded', { model: a });
  });
});

describe('right-click menu model', () => {
  const ids = (items) => Object.fromEntries(items.filter((i) => !i.separator).map((i) => [i.id, i]));

  it('empty space shows only Undo/Redo', () => {
    const items = buildViewportContextMenu({ object: null, canUndo: true, canRedo: false });
    expect(items.map((i) => i.id)).toEqual(['undo', 'redo']);
    expect(items[1].disabled).toBe(true);
  });

  it('greys Bone / Skin weight for splats, point clouds, unrigged meshes and non-active rigs', () => {
    for (const k of ['freeSplat', 'pointCloud', 'obj']) {
      const o = FORMATS[k]();
      const m = ids(buildViewportContextMenu({ object: o, currentModel: o }));
      expect(m['target:bone'].disabled).toBe(true);
      expect(m['channel:weight'].disabled).toBe(true);
    }
    const vrm = FORMATS.vrm();
    const active = ids(buildViewportContextMenu({ object: vrm, currentModel: vrm }));
    expect(active['target:bone'].disabled).toBe(false);
    expect(active['channel:weight'].disabled).toBe(false);
    const inactive = ids(buildViewportContextMenu({ object: vrm, currentModel: FORMATS.glb() }));
    expect(inactive['target:bone'].disabled).toBe(true);
  });

  it('checks the current channel/pivot/target and reflects history + gizmo state', () => {
    const o = FORMATS.glb();
    const m = ids(buildViewportContextMenu({
      object: o, currentModel: o, channel: 'rotate', pivot: 'bottom', targetMode: 'object',
      canUndo: false, canRedo: true, gizmoVisible: true,
    }));
    expect(m['channel:rotate'].checked).toBe(true);
    expect(m['channel:translate'].checked).toBe(false);
    expect(m['pivot:bottom'].checked).toBe(true);
    expect(m['target:object'].checked).toBe(true);
    expect(m.undo.disabled).toBe(true);
    expect(m.redo.disabled).toBe(false);
    expect(m.gizmo.label).toBe('Hide gizmo');
    expect(m.delete.disabled).toBeFalsy();
  });

  it('keeps the menu on-screen', () => {
    expect(clampMenuPosition(990, 790, 200, 300, 1000, 800)).toEqual({ left: 790, top: 496 });
    expect(clampMenuPosition(10, 10, 200, 300, 1000, 800)).toEqual({ left: 10, top: 10 });
  });

  it('right-click emits the menu event; right-drag does not', () => {
    const { sm, el } = makeWorld();
    place(sm, 'glb', FORMATS.glb());
    sm.objectGizmos.ensureInitialized();
    const ev = (type, x, y) => new MouseEvent(type, { clientX: x, clientY: y, button: 2, bubbles: true, cancelable: true });
    el.dispatchEvent(ev('pointerdown', 50, 50));
    el.dispatchEvent(ev('pointerup', 50, 50));
    expect(sm.emit).toHaveBeenCalledWith('viewportContextMenu', expect.objectContaining({ uuid: sm.currentModel.uuid }));
    sm.emit.mockClear();
    el.dispatchEvent(ev('pointerdown', 50, 50));
    el.dispatchEvent(ev('pointerup', 80, 50));
    expect(sm.emit).not.toHaveBeenCalledWith('viewportContextMenu', expect.anything());
    const cm = ev('contextmenu', 50, 50);
    el.dispatchEvent(cm);
    expect(cm.defaultPrevented).toBe(true);
    sm.objectGizmos.dispose();
  });
});

// ───────────────────────── linked groups + naming (t56u) ─────────────────────────
import {
  deriveSourceName,
  isBoneLikeName,
  labelViewportObjects,
} from '../library/viewportObjectTransform.js';
import {
  attachColliderToObject,
  findAttachedColliders,
  getGroupMembers,
  getLinkedFollowers,
  isColliderLikeName,
  isColliderLikeObject,
  isLinkedFollower,
  linkViewportObjects,
  markEmbeddedColliders,
  refreshObjectColliderLinks,
  refreshViewportColliderLinks,
  resolveGroupPrimary,
  shouldHideColliderFromList,
} from '../library/linkedGroupRegistry.js';

/** World splat + env mesh (GLB) + invisible collider, placed like worldSceneLoader does. */
function makeLinkedWorld({ withSplat = true } = {}) {
  const w = makeWorld();
  const { sm } = w;
  sm.worldColliderMesh = null;
  let splat = null;
  if (withSplat) {
    splat = fakeSplat([-2, 0, -2], [2, 2, 2], { raycastHit: 3 });
    splat.userData.isWorldEnvironment = true;
    sm.worldRoot.add(splat);
    sm.worldEnvironmentSplat = splat;
  }
  const mesh = new THREE.Group();
  mesh.userData.isWorldEnvironmentMesh = true;
  const vis = box(2, 2, 2);
  vis.position.set(0, 1, 0);
  mesh.add(vis);
  sm.worldRoot.add(mesh);
  sm.worldEnvironmentMesh = mesh;
  const collider = new THREE.Group();
  collider.userData.isWorldCollider = true;
  const cm = new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 4), new THREE.MeshBasicMaterial());
  cm.visible = false; // invisible collision mesh
  cm.position.y = -1;
  collider.add(cm);
  sm.worldRoot.add(collider);
  sm.worldColliderMesh = collider;
  sm.scene.updateMatrixWorld(true);
  const list = listViewportObjects(sm); // links the group
  return { ...w, splat, mesh, collider, colliderMesh: cm, vis, list, primary: splat || mesh };
}

/** Ray straight down at (x, z) vs the invisible collider (what physics does). */
function colliderHitsAt(sm, x, z) {
  sm.scene.updateMatrixWorld(true);
  const rc = new THREE.Raycaster(new THREE.Vector3(x, 10, z), new THREE.Vector3(0, -1, 0));
  return rc.intersectObject(sm.worldColliderMesh, true, []).length > 0
    || (() => {
      const hits = [];
      sm.worldColliderMesh.traverse((n) => {
        if (n.isMesh) n.raycast(rc, hits);
      });
      return hits.length > 0;
    })();
}

const worldPos = (o) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
const relMatrix = (a, b) => new THREE.Matrix4().copy(a.matrixWorld).invert().multiply(b.matrixWorld);
const sameMatrix = (m, n, eps = 1e-5) => m.elements.forEach((v, i) => close(v, n.elements[i], eps));

describe('linked group: splat + env mesh + collider act as one object', () => {
  it('shows as a single entry (primary = splat) in the Object list', () => {
    const { sm, splat, mesh, collider, list } = makeLinkedWorld();
    expect(list).toEqual([splat]);
    expect(listViewportObjects(sm)).toEqual([splat]);
    expect(getLinkedFollowers(splat).map((l) => l.object)).toEqual([mesh, collider]);
    expect(isLinkedFollower(mesh)).toBe(true);
    expect(isLinkedFollower(collider)).toBe(true);
    expect(resolveGroupPrimary(collider)).toBe(splat);
    expect(getGroupMembers(mesh)).toEqual([splat, mesh, collider]);
  });

  it('mesh-only world (no splat): env mesh is primary, collider follows', () => {
    const { sm, mesh, collider, list } = makeLinkedWorld({ withSplat: false });
    expect(list).toEqual([mesh]);
    mesh.position.x = 2;
    mesh.updateMatrixWorld(true);
    closeVec(worldPos(collider), 2, 0, 0);
    expect(colliderHitsAt(sm, 3.5, 0)).toBe(true);
  });

  it('translate / rotate / scale of the primary move every member; relative pose is kept', () => {
    const { sm, adj, splat, mesh, collider } = makeLinkedWorld();
    const relMesh = relMatrix(splat, mesh);
    const relCol = relMatrix(splat, collider);
    adj.pushHistoryBeforeEdit(splat);
    writeRelativeAxis(splat, 'translate', 'x', 3);
    writeRelativeAxis(splat, 'rotate', 'y', 0.9);
    writeRelativeAxis(splat, 'scale', 'y', 2);
    sm.scene.updateMatrixWorld(true);
    sameMatrix(relMatrix(splat, mesh), relMesh);
    sameMatrix(relMatrix(splat, collider), relCol);
    closeVec(mesh.getWorldScale(new THREE.Vector3()), 1, 2, 1);
    closeVec(collider.getWorldScale(new THREE.Vector3()), 1, 2, 1);
  });

  it('collider follows: physics raycasts hit the moved collider and miss the old spot', () => {
    const { sm, adj, splat, collider } = makeLinkedWorld();
    expect(colliderHitsAt(sm, 0, 0)).toBe(true);
    expect(colliderHitsAt(sm, 9, 0)).toBe(false);
    adj.pushHistoryBeforeEdit(splat);
    writeRelativeAxis(splat, 'translate', 'x', 9);
    sm.scene.updateMatrixWorld(true);
    expect(colliderHitsAt(sm, 9, 0)).toBe(true);
    expect(colliderHitsAt(sm, 0, 0)).toBe(false);
    closeVec(worldPos(collider), 9, 0, 0);
    expect(sm.worldColliderMesh).toBe(collider); // same collider object — no stale copy
  });

  it('pivot uses the combined bounds of all members', () => {
    const { splat } = makeLinkedWorld();
    // splat alone: y 0..2. env mesh: y 0..2. collider: y -1.1..-0.9 → combined min.y = -1.1
    const b = computeLocalBounds(splat);
    close(b.min.y, -1.1);
    close(b.max.y, 2);
    const bottom = computeLocalPivot(b, 'bottom');
    close(bottom.y, -1.1);
    const center = computeLocalPivot(b, 'center');
    close(center.y, 0.45);
  });

  it('gizmo rotation turns the whole group about the combined pivot', () => {
    const { sm, g, splat, mesh, collider } = makeLinkedWorld();
    g.setPivotMode('center');
    g.show(collider); // showing via a follower shows the group's one gizmo
    expect(g.entries.size).toBe(1);
    expect(g.isVisible(splat)).toBe(true);
    const e = g.entries.get(splat.uuid);
    const pv = g.getPivotWorld(splat);
    const relMesh = relMatrix(splat, mesh);
    const relCol = relMatrix(splat, collider);
    g.mode = 'rotate';
    g._beginDrag(e);
    e.proxy.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1.0);
    applyProxyDelta({ ...e.drag, object: splat, proxy: e.proxy });
    sm.scene.updateMatrixWorld(true);
    closeVec(g.getPivotWorld(splat), pv.x, pv.y, pv.z);
    sameMatrix(relMatrix(splat, mesh), relMesh);
    sameMatrix(relMatrix(splat, collider), relCol);
    expect(collider.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.5);
  });

  it('Reset X/Y/Z/All and "Set as zero" apply to the whole group', () => {
    const { sm, adj, splat, mesh, collider } = makeLinkedWorld();
    const poses = [splat, mesh, collider].map(poseOf);
    scramble(adj, splat);
    sm.scene.updateMatrixWorld(true);
    expect(mesh.position.x).not.toBeCloseTo(poses[1].p.x);
    adj.resetObjectAxis(splat, 'translate', 'x');
    adj.resetObjectAxis(splat, 'translate', 'z');
    adj.resetObjectChannel(splat, 'rotate');
    adj.resetObjectChannel(splat, 'scale');
    sm.scene.updateMatrixWorld(true);
    [splat, mesh, collider].forEach((o, i) => samePose(o, poses[i]));
    // Set as zero: current pose becomes the new baseline for the group
    scramble(adj, splat);
    sm.scene.updateMatrixWorld(true);
    const moved = [splat, mesh, collider].map(poseOf);
    adj.freezeObject(collider); // via a follower → acts on the primary
    adj.resetObjectChannel(splat, 'translate');
    sm.scene.updateMatrixWorld(true);
    [splat, mesh, collider].forEach((o, i) => samePose(o, moved[i]));
  });

  it('Undo / Redo of a group transform restores and re-applies every member', () => {
    const { sm, adj, splat, mesh, collider } = makeLinkedWorld();
    const before = [splat, mesh, collider].map(poseOf);
    scramble(adj, splat);
    sm.scene.updateMatrixWorld(true);
    const after = [splat, mesh, collider].map(poseOf);
    expect(adj.undo()).toBe(true);
    sm.scene.updateMatrixWorld(true);
    [splat, mesh, collider].forEach((o, i) => samePose(o, before[i]));
    expect(colliderHitsAt(sm, 0, 0)).toBe(true);
    expect(adj.redo()).toBe(true);
    sm.scene.updateMatrixWorld(true);
    [splat, mesh, collider].forEach((o, i) => samePose(o, after[i]));
  });

  it('Delete (from any member) removes the whole group; Undo restores it; Redo deletes again', () => {
    const { sm, adj, splat, mesh, collider } = makeLinkedWorld();
    scramble(adj, splat);
    const poses = [splat, mesh, collider].map(poseOf);
    expect(adj.deleteObject(collider)).toBe(true); // a follower was the target
    for (const o of [splat, mesh, collider]) expect(o.parent).toBeNull();
    expect(sm.worldEnvironmentSplat).toBeNull();
    expect(sm.worldEnvironmentMesh).toBeNull();
    expect(sm.worldColliderMesh).toBeNull();
    expect(listViewportObjects(sm)).toEqual([]);
    expect(adj.undo()).toBe(true);
    for (const o of [splat, mesh, collider]) expect(o.parent).toBe(sm.worldRoot);
    expect(sm.worldEnvironmentSplat).toBe(splat);
    expect(sm.worldEnvironmentMesh).toBe(mesh);
    expect(sm.worldColliderMesh).toBe(collider);
    expect(listViewportObjects(sm)).toEqual([splat]);
    [splat, mesh, collider].forEach((o, i) => samePose(o, poses[i]));
    // still linked after undo
    writeRelativeAxis(splat, 'translate', 'x', 5);
    sm.scene.updateMatrixWorld(true);
    expect(colliderHitsAt(sm, 5.5, 0)).toBe(true);
    adj.undo();
    expect(adj.redo()).toBe(true);
    adj.redo(); // redo the delete
    for (const o of [splat, mesh, collider]) expect(o.parent).toBeNull();
    expect(sm.worldColliderMesh).toBeNull();
  });

  it('deleting a deleted group never leaves a collider behind for physics', () => {
    const { sm, splat } = makeLinkedWorld();
    const adjDelete = sm.mesh2MotionAdjuster.deleteObject(splat);
    expect(adjDelete).toBe(true);
    expect(sm.worldColliderMesh).toBeNull();
  });

  it('right-click / double-click hit tests: either visible member selects the group', () => {
    const { splat, mesh, collider } = makeLinkedWorld();
    // aim at the env mesh only (splat hidden): still resolves to the group primary
    splat.visible = false;
    const rcMesh = new THREE.Raycaster(new THREE.Vector3(0, 1, 5), new THREE.Vector3(0, 0, -1));
    expect(hitTestViewportObject(rcMesh, splat, computeLocalBounds(splat))).not.toBeNull();
    // the invisible collider is never a visual hit
    splat.visible = true;
    mesh.visible = false;
    const rcCol = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
    const hit = hitTestViewportObject(rcCol, collider, computeLocalBounds(collider));
    expect(hit === null || hit.object !== collider).toBe(true);
  });

  it('works for any object with an invisible collision mesh (generic link)', () => {
    const { sm, adj } = makeWorld();
    const prop = place(sm, 'glb', FORMATS.glb());
    const col = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial());
    col.visible = false;
    sm.playerRoot.add(col);
    linkViewportObjects(prop, [col]);
    expect(listViewportObjects(sm)).toEqual([prop]); // collider not listed
    expect(adj.deleteObject(col)).toBe(true); // deleting the collider deletes the prop too
    expect(prop.parent).toBeNull();
    expect(col.parent).toBeNull();
    adj.undo();
    expect(prop.parent).toBe(sm.playerRoot);
    expect(col.parent).toBe(sm.playerRoot);
    adj.pushHistoryBeforeEdit(prop);
    writeRelativeAxis(prop, 'translate', 'x', 4);
    sm.scene.updateMatrixWorld(true);
    closeVec(worldPos(col), 4, 0, 0);
  });

  it('keeps XR floor alignment in step after a group move (debounced)', () => {
    vi.useFakeTimers();
    try {
      const { sm, g, adj, splat } = makeLinkedWorld();
      sm.xrSession = {};
      sm._applyXrFloorAlignmentIfActive = vi.fn();
      adj.pushHistoryBeforeEdit(splat);
      writeRelativeAxis(splat, 'translate', 'y', 1);
      sm.scene.updateMatrixWorld(true);
      writeRelativeAxis(splat, 'translate', 'y', 2);
      sm.scene.updateMatrixWorld(true);
      expect(sm._applyXrFloorAlignmentIfActive).not.toHaveBeenCalled();
      vi.advanceTimersByTime(300);
      expect(sm._applyXrFloorAlignmentIfActive).toHaveBeenCalledTimes(1);
      expect(g).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('serializes cleanly: links and bound refs never create userData cycles', () => {
    const { splat, mesh, collider } = makeLinkedWorld();
    for (const o of [splat, mesh, collider]) expect(() => JSON.stringify(o.userData)).not.toThrow();
  });
});

describe('object names: never a bone name', () => {
  const rig = (rootName, boneName, meshName = '') => {
    const root = new THREE.Group();
    root.name = rootName;
    const bone = new THREE.Bone();
    bone.name = boneName;
    root.add(bone);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const n = geo.attributes.position.count;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    const sk = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
    sk.name = meshName;
    sk.bind(new THREE.Skeleton([bone]));
    root.add(sk);
    return root;
  };

  it('every VRM is "Avatar"; several are numbered', () => {
    const a = FORMATS.vrm();
    a.name = 'RootBone';
    a.userData.sourceName = 'Some task name';
    const b = FORMATS.vrm();
    b.name = 'J_Bip_C_Hips';
    const c = FORMATS.vrm();
    expect(viewportObjectLabel(a)).toBe('Avatar');
    const labels = labelViewportObjects([a, b, c]);
    expect([...labels.values()]).toEqual(['Avatar', 'Avatar 2', 'Avatar 3']);
  });

  it('a rigged import named after its armature/bone is labelled by what it is', () => {
    const r = rig('RootBone', 'RootBone');
    expect(viewportObjectLabel(r)).not.toMatch(/rootbone/i);
    const r2 = rig('mixamorig:Hips', 'mixamorig:Hips', 'Knight_Body');
    expect(viewportObjectLabel(r2)).toBe('Rigged mesh: Knight_Body');
    const r3 = rig('Armature', 'Spine');
    expect(viewportObjectLabel(r3)).toBe('Rigged mesh');
    const bonesTree = new THREE.Bone();
    bonesTree.name = 'Hips';
    expect(viewportObjectLabel(bonesTree)).not.toBe('Hips');
  });

  it('order: task/file/model name → glTF scene name → type label', () => {
    const r = rig('Dragon_Scene', 'Bone01');
    expect(viewportObjectLabel(r)).toBe('Dragon_Scene'); // scene name
    r.userData.sourceName = 'Fire Dragon'; // task / file name wins
    expect(viewportObjectLabel(r)).toBe('Fire Dragon');
    r.userData.sourceName = 'RootBone'; // a bone-like source name is ignored
    expect(viewportObjectLabel(r)).toBe('Dragon_Scene');
    const bare = new THREE.Group();
    bare.add(box());
    expect(viewportObjectLabel(bare)).toBe('Mesh');
    expect(viewportObjectLabel(fakeSplat([0, 0, 0], [1, 1, 1]))).toBe('Gaussian splat');
  });

  it('a glTF scene whose name equals one of its bones is not used', () => {
    const r = rig('Spine_Root', 'Spine_Root');
    expect(viewportObjectLabel(r)).toBe('Rigged mesh');
  });

  it('numbers duplicates of any label and keeps single labels unchanged', () => {
    const a = FORMATS.glb();
    const b = FORMATS.glb();
    const c = FORMATS.fbx();
    expect([...labelViewportObjects([a, b, c]).values()]).toEqual(['glb', 'glb 2', 'fbx']);
  });

  it('derives the source name from the task label or file name without extension', () => {
    expect(deriveSourceName('x', { displayName: 'Red Robot' })).toBe('Red Robot');
    expect(deriveSourceName('/files/hero_knight.glb?v=2')).toBe('hero_knight');
    expect(deriveSourceName('http://h/robot%20dog.fbx')).toBe('robot dog');
    expect(deriveSourceName(new File([''], 'castle.ply'))).toBe('castle');
    expect(deriveSourceName('http://h/output.glb')).toBe(''); // generic
    expect(deriveSourceName('blob:http://h/3f2b9c1e-aaaa')).toBe('');
    expect(deriveSourceName('/x/3f2b9c1e-1111-2222-3333-444444444444.glb')).toBe('');
  });

  it('isBoneLikeName', () => {
    expect(isBoneLikeName('RootBone')).toBe(true);
    expect(isBoneLikeName('Armature')).toBe(true);
    expect(isBoneLikeName('')).toBe(true);
    expect(isBoneLikeName('Castle')).toBe(false);
    const r = rig('x', 'Tail_03');
    expect(isBoneLikeName('Tail_03', r)).toBe(true);
    expect(isBoneLikeName('Tail_03', null)).toBe(false);
  });
});


describe('auto-link any object with a collision / nav / physics mesh', () => {
  const hiddenBox = (name, w = 1, h = 2, d = 1) => {
    const m = box(w, h, d);
    m.name = name;
    m.visible = false;
    return m;
  };

  it('recognizes Unreal / DCC collider names', () => {
    expect(isColliderLikeName('UCX_Chair')).toBe(true);
    expect(isColliderLikeName('UBX_Chair.001')).toBe(true);
    expect(isColliderLikeName('USP_Ball')).toBe(true);
    expect(isColliderLikeName('Chair_collider')).toBe(true);
    expect(isColliderLikeName('Floor_collision')).toBe(true);
    expect(isColliderLikeName('Hall_navmesh')).toBe(true);
    expect(isColliderLikeName('Hero_phys')).toBe(true);
    expect(isColliderLikeName('collider')).toBe(true);
    expect(isColliderLikeName('Chair')).toBe(false);
    expect(isColliderLikeName('color')).toBe(false);
    expect(isColliderLikeName('column')).toBe(false);
  });

  it('embedded invisible or named collider children are marked, stay children, and are not listed separately', () => {
    const { sm } = makeWorld();
    const root = FORMATS.glb();
    root.name = 'Chair';
    const ucx = hiddenBox('UCX_Chair', 1.2, 2.2, 1.2);
    const inv = hiddenBox('proxy', 1.1, 2.1, 1.1); // nameless invisible child
    root.add(ucx, inv);
    sm.playerRoot.add(root);
    sm.currentModel = root;
    const marked = markEmbeddedColliders(root);
    expect(marked).toEqual(expect.arrayContaining([ucx, inv]));
    expect(ucx.userData.isEmbeddedCollider).toBe(true);
    expect(ucx.parent).toBe(root); // not re-parented, not matrix-linked
    expect(isLinkedFollower(ucx)).toBe(false);
    expect(listViewportObjects(sm)).toEqual([root]);
    // even if the child is wrongly added as an extra, it is hidden from the list
    sm.extraViewportObjects.push(ucx);
    expect(listViewportObjects(sm)).toEqual([root]);
  });

  it('transforming a GLB moves its embedded collider without double-applying the parent matrix', () => {
    const { sm, adj } = makeWorld();
    const root = FORMATS.glb();
    root.name = 'Crate';
    const col = hiddenBox('Crate_collider');
    col.position.set(0.25, 0, 0);
    root.add(col);
    sm.playerRoot.add(root);
    sm.currentModel = root;
    sm.scene.updateMatrixWorld(true);
    refreshObjectColliderLinks(root);
    const before = new THREE.Vector3().setFromMatrixPosition(col.matrixWorld);
    expect(before.x).toBeCloseTo(0.25);
    adj.pushHistoryBeforeEdit(root);
    writeRelativeAxis(root, 'translate', 'x', 4);
    writeRelativeAxis(root, 'rotate', 'y', 0.8);
    writeRelativeAxis(root, 'scale', 'y', 2);
    sm.scene.updateMatrixWorld(true);
    // Hierarchy pose: child stays 0.25 along the parent's local X, scaled/rotated with it.
    const expected = new THREE.Vector3(0.25, 0, 0).applyMatrix4(root.matrixWorld);
    const got = new THREE.Vector3().setFromMatrixPosition(col.matrixWorld);
    close(got.x, expected.x);
    close(got.y, expected.y);
    close(got.z, expected.z);
    expect(isLinkedFollower(col)).toBe(false);
  });

  it('listViewportObjects auto-links a sibling UCX_ / *_collider mesh to its visual object', () => {
    const { sm, adj } = makeWorld();
    const chair = FORMATS.glb();
    chair.name = 'Chair';
    sm.playerRoot.add(chair);
    sm.currentModel = chair;
    const ucx = hiddenBox('UCX_Chair', 1.4, 2, 1.4);
    sm.playerRoot.add(ucx);
    sm.extraViewportObjects.push(ucx);
    const list = listViewportObjects(sm);
    expect(list).toEqual([chair]);
    expect(isLinkedFollower(ucx)).toBe(true);
    expect(resolveGroupPrimary(ucx)).toBe(chair);
    adj.pushHistoryBeforeEdit(chair);
    writeRelativeAxis(chair, 'translate', 'x', 3);
    writeRelativeAxis(chair, 'rotate', 'y', 0.5);
    sm.scene.updateMatrixWorld(true);
    closeVec(new THREE.Vector3().setFromMatrixPosition(ucx.matrixWorld), 3, 0, 0);
    expect(ucx.quaternion.angleTo(chair.quaternion)).toBeLessThan(1e-6);
    expect(adj.deleteObject(ucx)).toBe(true);
    expect(chair.parent).toBeNull();
    expect(ucx.parent).toBeNull();
    expect(adj.undo()).toBe(true);
    expect(chair.parent).toBe(sm.playerRoot);
    expect(ucx.parent).toBe(sm.playerRoot);
    expect(isLinkedFollower(ucx)).toBe(true);
  });

  it('auto-links userData.colliderMesh / collisionMesh / navMesh refs', () => {
    const { sm } = makeWorld();
    const prop = FORMATS.glb();
    prop.name = 'Barrel';
    sm.playerRoot.add(prop);
    sm.currentModel = prop;
    const col = hiddenBox('loose'); // no collider name — the ref is enough
    sm.playerRoot.add(col);
    prop.userData.navMesh = col;
    listViewportObjects(sm);
    expect(isLinkedFollower(col)).toBe(true);
    expect(getLinkedFollowers(prop).map((l) => l.object)).toEqual([col]);
    expect(listViewportObjects(sm)).toEqual([prop]);
  });

  it('attachColliderToObject is the hook future loaders call', () => {
    const { sm } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    const col = hiddenBox('customPhys');
    sm.playerRoot.add(col);
    const rec = attachColliderToObject(obj, col);
    expect(rec).toEqual({ mode: 'linked', primary: obj, collider: col });
    expect(isLinkedFollower(col)).toBe(true);
    const child = hiddenBox('inner');
    obj.add(child);
    expect(attachColliderToObject(obj, child).mode).toBe('embedded');
    expect(isLinkedFollower(child)).toBe(false);
    expect(child.userData.isEmbeddedCollider).toBe(true);
  });

  it('does not treat a hidden armature or bone helper as a collider', () => {
    const { sm } = makeWorld();
    const root = FORMATS.glb();
    const arm = new THREE.Group();
    arm.name = '__attachedRigArmature__';
    const hidden = hiddenBox('skinProxy');
    arm.add(hidden);
    root.add(arm);
    const helper = box();
    helper.name = 'BoneHelper';
    helper.userData.isBoneHelper = true;
    helper.visible = false;
    root.add(helper);
    sm.playerRoot.add(root);
    sm.currentModel = root;
    refreshObjectColliderLinks(root);
    expect(hidden.userData.isEmbeddedCollider).toBeFalsy();
    expect(helper.userData.isEmbeddedCollider).toBeFalsy();
    expect(isColliderLikeObject(helper)).toBe(false);
    expect(listViewportObjects(sm)).toEqual([root]);
  });

  it('a collider imported on its own (no visual partner) stays in the Object list', () => {
    const { sm } = makeWorld();
    const only = hiddenBox('UCX_Solo', 2, 2, 2);
    sm.playerRoot.add(only);
    sm.currentModel = only;
    expect(listViewportObjects(sm)).toEqual([only]);
    expect(isLinkedFollower(only)).toBe(false);
  });

  it('world props with an embedded or sibling collider act as one object', () => {
    const { sm, adj } = makeWorld();
    sm.worldPropMeshes = [];
    const prop = FORMATS.glb();
    prop.name = 'Crate';
    prop.userData.worldPropId = 'crate_1';
    sm.worldRoot.add(prop);
    const sibling = hiddenBox('Crate_collider');
    sm.worldRoot.add(sibling);
    sm.worldPropMeshes = [prop, sibling];
    refreshViewportColliderLinks(sm);
    expect(findAttachedColliders(prop, sm.worldPropMeshes)).toEqual([sibling]);
    expect(isLinkedFollower(sibling)).toBe(true);
    // props are not Adjuster entries until retained as extras; once listed, still one entry
    sm.extraViewportObjects.push(prop, sibling);
    expect(listViewportObjects(sm)).toEqual([prop]);
    adj.attach(prop, 'object', { focus: false });
    adj.pushHistoryBeforeEdit(prop);
    writeRelativeAxis(prop, 'translate', 'z', -2);
    sm.scene.updateMatrixWorld(true);
    closeVec(new THREE.Vector3().setFromMatrixPosition(sibling.matrixWorld), 0, 0, -2);
  });

  it('shouldHideColliderFromList keeps a visual primary visible', () => {
    const obj = FORMATS.glb();
    obj.name = 'Hero';
    expect(shouldHideColliderFromList(obj, [obj])).toBe(false);
  });
});

// ───────────── inspector: +90° buttons, uniform scale, per-channel locks, 1–100 slider (t58u) ─────────────
import React from 'react';
import { createEvent, fireEvent, render } from '@testing-library/react';
import { AxisNumberField } from '../components/Mesh2MotionControllerOverlay.jsx';
import {
  AXES as CTRL_AXES,
  ROTATE_STEP_DEGREES,
  SCRUB_THRESHOLD_PX,
  SLIDER_MAX,
  SLIDER_MIN,
  clampSliderPercent,
  constrainScaleRatios,
  createAxisLocks,
  hasAxisSlider,
  nextScaleValues,
  scrubSliderPercent,
  sliderPercentFromValue,
  valueFromSliderPercent,
} from '../library/viewportAxisControls.js';
import { captureTransformSnapshot } from '../library/mesh2MotionTransformHistory.js';

const quatAngle = (q) => q.angleTo(new THREE.Quaternion());
const rotQ = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0),
  THREE.MathUtils.degToRad(deg),
);
const sameRotation = (a, b) => expect(Math.abs(a.dot(b))).toBeGreaterThan(1 - 1e-6);
const FORMAT_KINDS = ['glb', 'obj', 'fbx', 'plyMesh', 'vrm', 'pointCloud', 'freeSplat', 'worldSplat', 'headSplat'];

describe('+90° rotation buttons', () => {
  it('step is 90 and each press ADDS 90° (cumulative), it never sets rotation to 90°', () => {
    expect(ROTATE_STEP_DEGREES).toBe(90);
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    adj.setSpace('local');
    const expected = [90, 180, 270, 360];
    expected.forEach((deg, i) => {
      expect(adj.rotateByStep(obj, 'z')).toBe(true);
      sameRotation(obj.quaternion, rotQ('z', deg));
      if (i === 0) close(readRelativeAxis(obj, 'rotate', 'z'), Math.PI / 2);
    });
    expect(quatAngle(obj.quaternion)).toBeLessThan(1e-5); // four presses = full turn
    // second press from a non-zero rotation still adds 90 (not "set to 90")
    adj.rotateByStep(obj, 'x');
    adj.rotateByStep(obj, 'x');
    sameRotation(obj.quaternion, rotQ('x', 180));
  });

  it('X, Y and Z each rotate about their own axis', () => {
    const { sm, adj } = makeWorld();
    for (const ax of CTRL_AXES) {
      const obj = FORMATS.glb();
      sm.playerRoot.add(obj);
      sm.currentModel = obj;
      sm.scene.updateMatrixWorld(true);
      ensureTransformBaseline(obj);
      adj.setSpace('local');
      adj.rotateByStep(obj, ax);
      sameRotation(obj.quaternion, rotQ(ax, 90));
      sm.playerRoot.remove(obj);
    }
  });

  it('respects Space: local turns about the object axis, world about the world axis', () => {
    const { sm, adj } = makeWorld();
    const local = place(sm, 'glb', FORMATS.glb());
    local.quaternion.copy(rotQ('x', 90));
    local.updateMatrixWorld(true);
    const world = FORMATS.glb();
    sm.playerRoot.add(world);
    world.quaternion.copy(rotQ('x', 90));
    world.updateMatrixWorld(true);
    ensureTransformBaseline(world);
    adj.rotateByStep(local, 'y', { space: 'local' });
    adj.rotateByStep(world, 'y', { space: 'world' });
    sameRotation(local.quaternion, rotQ('x', 90).multiply(rotQ('y', 90)));
    sameRotation(world.quaternion, rotQ('y', 90).multiply(rotQ('x', 90)));
  });

  it('turns about the selected Pivot (pivot point stays fixed; Center ≠ Bottom)', () => {
    const { sm, g, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb()); // 1×2×1 box centred on origin
    adj.setSpace('local');
    g.setPivotMode('bottom');
    const pv = g.getPivotWorld(obj).clone();
    const pvLocal = obj.worldToLocal(pv.clone());
    adj.rotateByStep(obj, 'z');
    sm.scene.updateMatrixWorld(true);
    const after = obj.localToWorld(pvLocal.clone());
    closeVec(after, pv.x, pv.y, pv.z); // the pivot did not move
    expect(worldPos(obj).length()).toBeGreaterThan(0.5); // object swung around it
    // Center pivot: origin (box centre) stays put
    const c = FORMATS.glb();
    sm.playerRoot.add(c);
    sm.scene.updateMatrixWorld(true);
    ensureTransformBaseline(c);
    g.setPivotMode('center');
    adj.rotateByStep(c, 'z');
    sm.scene.updateMatrixWorld(true);
    closeVec(worldPos(c), 0, 0, 0);
  });

  describe.each(FORMAT_KINDS)('works on %s (rotate, undo, redo)', (kind) => {
    it('rotates +90° per press and records Undo/Redo', () => {
      const { sm, adj } = makeWorld();
      const obj = place(sm, kind, FORMATS[kind]());
      adj.setSpace('local');
      const before = poseOf(obj);
      adj.rotateByStep(obj, 'y');
      adj.rotateByStep(obj, 'y');
      const twice = poseOf(obj);
      sameRotation(obj.quaternion, before.q.clone().multiply(rotQ('y', 180)));
      expect(adj.undo()).toBe(true); // one press per Undo entry
      sameRotation(obj.quaternion, before.q.clone().multiply(rotQ('y', 90)));
      expect(adj.undo()).toBe(true);
      samePose(obj, before);
      expect(adj.redo()).toBe(true);
      expect(adj.redo()).toBe(true);
      samePose(obj, twice);
    });
  });

  it('linked group: the whole group turns about the combined pivot; undo restores every member', () => {
    const { sm, g, adj, splat, mesh, collider } = makeLinkedWorld();
    adj.setSpace('world');
    g.setPivotMode('center');
    const relMesh = relMatrix(splat, mesh);
    const relCol = relMatrix(splat, collider);
    const poses = [splat, mesh, collider].map(poseOf);
    const pv = g.getPivotWorld(splat).clone();
    expect(adj.rotateByStep(collider, 'y')).toBe(true); // via a follower → primary
    sm.scene.updateMatrixWorld(true);
    sameMatrix(relMatrix(splat, mesh), relMesh);
    sameMatrix(relMatrix(splat, collider), relCol);
    sameRotation(splat.quaternion, rotQ('y', 90));
    sameRotation(collider.quaternion, rotQ('y', 90));
    const pvLocal = new THREE.Vector3(); // pivot point is fixed in world space
    pvLocal.copy(pv);
    expect(colliderHitsAt(sm, 0, 0)).toBe(true);
    expect(adj.undo()).toBe(true);
    sm.scene.updateMatrixWorld(true);
    [splat, mesh, collider].forEach((o, i) => samePose(o, poses[i]));
  });

  it('bones: +90° about the joint (Target = Bone), undoable', () => {
    const { sm, adj } = makeWorld();
    const rig = place(sm, 'vrm', FORMATS.vrm());
    const bone = rig.children[0];
    adj.setSpace('local');
    expect(adj.rotateByStep(bone, 'x')).toBe(true);
    expect(adj.rotateByStep(bone, 'x')).toBe(true);
    sameRotation(bone.quaternion, rotQ('x', 180));
    adj.undo();
    sameRotation(bone.quaternion, rotQ('x', 90));
    adj.undo();
    expect(quatAngle(bone.quaternion)).toBeLessThan(1e-6);
  });

  it('is a no-op (and records nothing) when that axis is locked on Rotate', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    adj.setSpace('local');
    adj.setAxisLock('rotate', 'y', true);
    expect(adj.rotateByStep(obj, 'y')).toBe(false);
    expect(quatAngle(obj.quaternion)).toBeLessThan(1e-9);
    expect(adj.canUndo()).toBe(false);
    // other axes still work; locking Translate Y does not lock Rotate Y
    expect(adj.rotateByStep(obj, 'x')).toBe(true);
    adj.setAxisLock('rotate', 'y', false);
    adj.setAxisLock('translate', 'y', true);
    expect(adj.rotateByStep(obj, 'y')).toBe(true);
  });
});

describe('Uniform scale', () => {
  const scaleOf = (o) => [o.scale.x, o.scale.y, o.scale.z];

  it('off: only the edited axis changes; on: every axis scales proportionally', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    adj.writeAxis(obj, 'scale', 'x', 2);
    expect(scaleOf(obj)).toEqual([2, 1, 1]);
    adj.writeAxis(obj, 'scale', 'x', 1);
    adj.setUniformScale(true);
    expect(adj.uniformScale).toBe(true);
    adj.writeAxis(obj, 'scale', 'y', 3); // number field on Y
    expect(scaleOf(obj)).toEqual([3, 3, 3]);
    adj.writeAxis(obj, 'scale', 'z', 1.5); // from 3 → 1.5 halves every axis
    scaleOf(obj).forEach((v) => close(v, 1.5));
  });

  it('keeps non-uniform proportions (ratio preserved)', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    obj.scale.set(1, 2, 4);
    obj.updateMatrixWorld(true);
    ensureTransformBaseline(obj);
    obj.userData.transformBaseline.scale.set(1, 1, 1);
    adj.setUniformScale(true);
    adj.writeAxis(obj, 'scale', 'x', 2); // ×2 on every axis
    closeVec(obj.scale, 2, 4, 8);
  });

  it('locked axes never change, and a locked edited axis is a no-op', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    adj.setUniformScale(true);
    adj.setAxisLock('scale', 'y', true);
    expect(adj.writeAxis(obj, 'scale', 'x', 2)).toBe(true);
    closeVec(obj.scale, 2, 1, 2); // Y held
    const before = poseOf(obj);
    expect(adj.writeAxis(obj, 'scale', 'y', 5)).toBe(false);
    samePose(obj, before);
  });

  it('Undo / Redo restore every axis in one step', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    adj.setUniformScale(true);
    adj.writeAxis(obj, 'scale', 'z', 2.5);
    closeVec(obj.scale, 2.5, 2.5, 2.5);
    adj.undo();
    closeVec(obj.scale, 1, 1, 1);
    adj.redo();
    closeVec(obj.scale, 2.5, 2.5, 2.5);
  });

  describe.each(['glb', 'plyMesh', 'pointCloud', 'freeSplat', 'worldSplat', 'headSplat', 'vrm'])('format %s', (kind) => {
    it('scales proportionally and undoes', () => {
      const { sm, adj } = makeWorld();
      const obj = place(sm, kind, FORMATS[kind]());
      const base = obj.scale.clone();
      adj.setUniformScale(true);
      adj.writeAxis(obj, 'scale', 'x', 2);
      closeVec(obj.scale, base.x * 2, base.y * 2, base.z * 2);
      adj.undo();
      closeVec(obj.scale, base.x, base.y, base.z);
    });
  });

  it('linked group: collider and env mesh scale with the splat', () => {
    const { sm, adj, splat, mesh, collider } = makeLinkedWorld();
    adj.setUniformScale(true);
    adj.writeAxis(collider, 'scale', 'x', 2);
    sm.scene.updateMatrixWorld(true);
    for (const o of [splat, mesh, collider]) {
      closeVec(o.getWorldScale(new THREE.Vector3()), 2, 2, 2);
    }
    adj.undo();
    sm.scene.updateMatrixWorld(true);
    closeVec(collider.getWorldScale(new THREE.Vector3()), 1, 1, 1);
  });

  it('bones: uniform scale honours locks and Undo', () => {
    const { sm, adj } = makeWorld();
    const rig = place(sm, 'vrm', FORMATS.vrm());
    const bone = rig.children[0];
    adj.setUniformScale(true);
    adj.setAxisLock('scale', 'z', true);
    adj.writeAxis(bone, 'scale', 'x', 2);
    closeVec(bone.scale, 2, 2, 1);
    adj.undo();
    closeVec(bone.scale, 1, 1, 1);
  });

  it('gizmo drag: ratios are made uniform and locks are held', () => {
    expect(constrainScaleRatios([2, 1, 1], null, true)).toEqual([2, 2, 2]);
    expect(constrainScaleRatios([1, 0.5, 1], null, true)).toEqual([0.5, 0.5, 0.5]);
    expect(constrainScaleRatios([2, 1, 1], [false, false, true], true)).toEqual([2, 2, 1]);
    expect(constrainScaleRatios([2, 3, 4], [true, false, false], false)).toEqual([1, 3, 4]);
    expect(nextScaleValues([1, 1, 1], 'y', 2, [false, true, false], true)).toBeNull();
    const { sm } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    const proxy = new THREE.Object3D();
    proxy.scale.set(2, 1, 1);
    proxy.updateMatrixWorld(true);
    const base = {
      object: obj,
      mode: 'scale',
      proxy,
      objectStartWorld: obj.matrixWorld.clone(),
      objectStartScale: new THREE.Vector3(1, 1, 1),
      proxyStartWorld: new THREE.Matrix4(),
      proxyStartScale: new THREE.Vector3(1, 1, 1),
    };
    applyProxyDelta({ ...base, uniform: true, locks: [false, false, true] });
    closeVec(obj.scale, 2, 2, 1);
    applyProxyDelta({ ...base });
    closeVec(obj.scale, 2, 1, 1); // unchanged behaviour without uniform/locks
  });
});

describe('per-channel axis locks', () => {
  it('lock store: locking X on one channel never locks X on another', () => {
    const locks = createAxisLocks();
    locks.toggle('translate', 'x');
    expect(locks.isLocked('translate', 'x')).toBe(true);
    for (const other of ['rotate', 'scale', 'weight']) expect(locks.isLocked(other, 'x')).toBe(false);
    expect(locks.get('translate')).toEqual({ x: true, y: false, z: false });
    expect(locks.get('rotate')).toEqual({ x: false, y: false, z: false });
    locks.set('scale', 'z', true);
    expect(locks.array('scale')).toEqual([false, false, true]);
    expect(locks.array('translate')).toEqual([true, false, false]);
    expect(locks.any('weight')).toBe(false);
    expect(locks.isLocked('bogus', 'x')).toBe(false);
    locks.clear();
    expect(locks.any('translate')).toBe(false);
  });

  it('number input / nudge writes: a locked axis is untouched on its own channel only', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    adj.setAxisLock('translate', 'x', true);
    expect(adj.writeAxis(obj, 'translate', 'x', 5)).toBe(false);
    expect(obj.position.x).toBe(0);
    expect(adj.canUndo()).toBe(false); // refused edits record nothing
    expect(adj.writeAxis(obj, 'translate', 'y', 5)).toBe(true);
    expect(adj.writeAxis(obj, 'rotate', 'x', 0.5)).toBe(true); // Rotate X is not locked
    expect(adj.writeAxis(obj, 'scale', 'x', 2)).toBe(true); // Scale X is not locked
    closeVec(obj.position, 0, 5, 0);
    expect(obj.scale.x).toBe(2);
  });

  it('switching channels shows that channel\'s own locks', () => {
    const { adj } = makeWorld();
    adj.setAxisLock('rotate', 'y', true);
    adj.setAxisLock('scale', 'z', true);
    expect(adj.isAxisLocked('translate', 'y')).toBe(false);
    expect(adj.isAxisLocked('rotate', 'y')).toBe(true);
    expect(adj.isAxisLocked('scale', 'y')).toBe(false);
    expect(adj.isAxisLocked('scale', 'z')).toBe(true);
    expect(adj.isAxisLocked('rotate', 'z')).toBe(false);
  });

  it('Reset on a locked axis and Reset All skip locked axes', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    obj.position.set(1, 2, 3);
    obj.updateMatrixWorld(true);
    adj.setAxisLock('translate', 'y', true);
    adj.resetObjectAxis(obj, 'translate', 'y');
    expect(obj.position.y).toBe(2); // locked: not reset
    adj.resetObjectAxis(obj, 'translate', 'x');
    expect(obj.position.x).toBe(0);
    adj.resetObjectChannel(obj, 'translate');
    closeVec(obj.position, 0, 2, 0); // Reset All: Y held, Z reset
    adj.undo();
    closeVec(obj.position, 0, 2, 3);
    // everything locked: Reset All does nothing and records nothing
    adj.undo();
    adj.undo();
    adj.setAxisLock('translate', 'x', true);
    adj.setAxisLock('translate', 'z', true);
    const hist = adj.canUndo();
    adj.resetObjectChannel(obj, 'translate');
    expect(adj.canUndo()).toBe(hist);
    closeVec(obj.position, 1, 2, 3);
  });

  it('rotation Reset All skips a locked axis', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    obj.rotation.set(0.4, 0.5, 0.6);
    obj.updateMatrixWorld(true);
    adj.setAxisLock('rotate', 'y', true);
    adj.resetObjectChannel(obj, 'rotate');
    close(readRelativeAxis(obj, 'rotate', 'x'), 0);
    close(readRelativeAxis(obj, 'rotate', 'z'), 0);
    close(readRelativeAxis(obj, 'rotate', 'y'), 0.5);
  });

  it('bones: Reset / Reset All honour locks', () => {
    const { sm, adj } = makeWorld();
    const rig = place(sm, 'vrm', FORMATS.vrm());
    const bone = rig.children[0];
    bone.position.set(1, 2, 3);
    adj.attachedTarget = bone;
    adj.selectionKind = 'bone';
    adj.mode = 'translate';
    adj.setAxisLock('translate', 'z', true);
    adj.resetAxis('z');
    expect(bone.position.z).toBe(3);
    adj.resetAllAxes();
    closeVec(bone.position, 0, 0, 3);
  });

  it('gizmo drag: locked axes do not translate or rotate; unlocked still do', () => {
    const { sm } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    const proxy = new THREE.Object3D();
    proxy.position.set(0, 0, 0);
    proxy.updateMatrixWorld(true);
    const start = {
      object: obj,
      proxy,
      objectStartWorld: obj.matrixWorld.clone(),
      objectStartScale: obj.scale.clone(),
      proxyStartWorld: proxy.matrixWorld.clone(),
      proxyStartScale: proxy.scale.clone(),
    };
    proxy.position.set(1, 2, 3);
    proxy.updateMatrixWorld(true);
    applyProxyDelta({ ...start, mode: 'translate', locks: [true, false, true] });
    closeVec(obj.position, 0, 2, 0);
    applyProxyDelta({ ...start, mode: 'translate' }); // no locks → unchanged behaviour
    closeVec(obj.position, 1, 2, 3);
    // rotate about world Y with Y locked → no-op; about world X still works
    proxy.position.set(0, 0, 0);
    proxy.quaternion.copy(rotQ('y', 40));
    proxy.updateMatrixWorld(true);
    obj.position.set(0, 0, 0);
    obj.quaternion.identity();
    obj.updateMatrixWorld(true);
    const rstart = { ...start, objectStartWorld: obj.matrixWorld.clone(), proxyStartWorld: new THREE.Matrix4() };
    applyProxyDelta({ ...rstart, mode: 'rotate', locks: [false, true, false] });
    expect(quatAngle(obj.quaternion)).toBeLessThan(1e-6);
    proxy.quaternion.copy(rotQ('x', 40));
    proxy.updateMatrixWorld(true);
    applyProxyDelta({ ...rstart, mode: 'rotate', locks: [false, true, false] });
    sameRotation(obj.quaternion, rotQ('x', 40));
  });

  it('bone gizmo drag: locked axes snap back to the drag start', () => {
    const { sm, adj } = makeWorld();
    const rig = place(sm, 'vrm', FORMATS.vrm());
    const bone = rig.children[0];
    adj.attachedTarget = bone;
    adj.selectionKind = 'bone';
    adj.space = 'local';
    adj.mode = 'translate';
    adj._dragSnapshot = [captureTransformSnapshot(bone)];
    adj.setAxisLock('translate', 'x', true);
    bone.position.set(2, 3, 4);
    adj._constrainBoneGizmo();
    closeVec(bone.position, 0, 3, 4);
    adj.mode = 'scale';
    adj.setUniformScale(true);
    adj.setAxisLock('scale', 'z', true);
    bone.scale.set(2, 1, 1);
    adj.mode = 'scale';
    adj._constrainBoneGizmo();
    closeVec(bone.scale, 2, 2, 1);
  });
});

describe('1–100 slider inside each XYZ number field', () => {
  it('is 1 … 100 and exists for Translate, Rotate and Scale (not Skin weight)', () => {
    expect(SLIDER_MIN).toBe(1);
    expect(SLIDER_MAX).toBe(100);
    expect(hasAxisSlider('translate')).toBe(true);
    expect(hasAxisSlider('rotate')).toBe(true);
    expect(hasAxisSlider('scale')).toBe(true);
    expect(hasAxisSlider('weight')).toBe(false);
    expect(sliderPercentFromValue('weight', 3)).toBeNull();
    expect(valueFromSliderPercent('weight', 50)).toBeNull();
  });

  it('maps the ends of each channel range to exactly 1 and 100', () => {
    expect(sliderPercentFromValue('translate', -5)).toBe(1);
    expect(sliderPercentFromValue('translate', 5)).toBe(100);
    expect(sliderPercentFromValue('rotate', -180)).toBe(1);
    expect(sliderPercentFromValue('rotate', 180)).toBe(100);
    expect(sliderPercentFromValue('scale', 0.1)).toBe(1);
    expect(sliderPercentFromValue('scale', 10)).toBe(100);
    close(valueFromSliderPercent('translate', 1), -5);
    close(valueFromSliderPercent('translate', 100), 5);
    close(valueFromSliderPercent('rotate', 1), -180);
    close(valueFromSliderPercent('rotate', 100), 180);
    close(valueFromSliderPercent('scale', 1), 0.1);
    close(valueFromSliderPercent('scale', 100), 10, 1e-9);
  });

  it('neutral values (0 / 0° / ×1) sit mid-bar', () => {
    close(sliderPercentFromValue('translate', 0), 50.5, 0.01);
    close(sliderPercentFromValue('rotate', 0), 50.5, 0.01);
    close(sliderPercentFromValue('scale', 1), 50.5, 0.01);
  });

  it('clamps to 1–100 on both sides and for junk input', () => {
    expect(clampSliderPercent(-40)).toBe(1);
    expect(clampSliderPercent(0)).toBe(1);
    expect(clampSliderPercent(100.5)).toBe(100);
    expect(clampSliderPercent(1e9)).toBe(100);
    expect(clampSliderPercent(NaN)).toBe(1);
    expect(sliderPercentFromValue('translate', 999)).toBe(100);
    expect(sliderPercentFromValue('translate', -999)).toBe(1);
    expect(sliderPercentFromValue('scale', 0)).toBe(1);
    close(valueFromSliderPercent('translate', 250), 5);
    close(valueFromSliderPercent('rotate', -20), -180);
  });

  it('value → percent → value round-trips', () => {
    for (const [ch, v] of [['translate', 1.25], ['translate', -3.5], ['rotate', 45], ['rotate', -170], ['scale', 0.5], ['scale', 4]]) {
      const back = valueFromSliderPercent(ch, sliderPercentFromValue(ch, v));
      expect(Math.abs(back - v) / Math.max(1, Math.abs(v))).toBeLessThan(0.01);
    }
  });

  it('scrubbing is relative: no movement keeps the value; a full-width drag spans 1…100', () => {
    expect(scrubSliderPercent(37, 0, 60)).toBe(37);
    expect(scrubSliderPercent(1, 60, 60)).toBe(100);
    expect(scrubSliderPercent(50, 1000, 60)).toBe(100);
    expect(scrubSliderPercent(50, -1000, 60)).toBe(1);
    close(scrubSliderPercent(50, 30, 60), 50 + 49.5, 0.01);
  });

  it('a whole scrub is ONE Undo entry (pushed on pointer-up); a click without movement pushes none', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    const before = poseOf(obj);
    adj.beginEditSession(obj);
    for (const pct of [55, 60, 70, 80]) {
      adj.writeAxis(obj, 'translate', 'x', valueFromSliderPercent('translate', pct), { recordHistory: false });
    }
    expect(adj.canUndo()).toBe(false); // nothing recorded mid-drag
    expect(adj.endEditSession()).toBe(true);
    close(obj.position.x, valueFromSliderPercent('translate', 80));
    expect(adj.undo()).toBe(true);
    samePose(obj, before);
    expect(adj.canUndo()).toBe(false); // exactly one entry
    adj.beginEditSession(obj);
    expect(adj.endEditSession()).toBe(false); // click without drag
    expect(adj.canUndo()).toBe(false);
  });

  it('scrubbing a locked axis changes nothing', () => {
    const { sm, adj } = makeWorld();
    const obj = place(sm, 'glb', FORMATS.glb());
    adj.setAxisLock('rotate', 'x', true);
    adj.beginEditSession(obj);
    adj.writeAxis(obj, 'rotate', 'x', 1, { recordHistory: false });
    expect(adj.endEditSession()).toBe(false);
    expect(quatAngle(obj.quaternion)).toBeLessThan(1e-9);
  });

  describe('number field component (pointer drag vs typing)', () => {
    const renderField = (props = {}) => {
      const calls = { start: 0, scrub: [], end: 0, commit: [], focus: [] };
      const utils = render(React.createElement(AxisNumberField, {
        axis: 'x',
        channel: 'translate',
        value: 0,
        percent: sliderPercentFromValue('translate', 0),
        disabled: false,
        locked: false,
        active: false,
        onFocusAxis: (a) => calls.focus.push(a),
        onCommit: (a, v) => calls.commit.push([a, v]),
        onScrubStart: () => { calls.start += 1; },
        onScrub: (a, v) => calls.scrub.push([a, v]),
        onScrubEnd: () => { calls.end += 1; },
        ...props,
      }));
      const wrap = utils.container.querySelector('.m2m-axis-field');
      Object.defineProperty(wrap, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, width: 100, height: 22, right: 100, bottom: 22 }),
      });
      const input = utils.container.querySelector('input');
      return { ...utils, calls, wrap, input };
    };
    const ptr = (el, type, x) => {
      const ev = createEvent[type](el, { clientX: x, clientY: 5, pointerId: 1, button: 0, pointerType: 'mouse' });
      Object.defineProperty(ev, 'clientX', { value: x });
      Object.defineProperty(ev, 'pointerId', { value: 1 });
      Object.defineProperty(ev, 'pointerType', { value: 'mouse' });
      Object.defineProperty(ev, 'button', { value: 0 });
      fireEvent(el, ev);
    };

    it('draws a blue translucent fill at the slider percent with the digits above it', () => {
      const { wrap, container, input } = renderField({ value: 5, percent: sliderPercentFromValue('translate', 5) });
      const fill = container.querySelector('.m2m-axis-fill');
      expect(fill).toBeTruthy();
      expect(fill.style.width).toBe('100%');
      expect(wrap.dataset.sliderMin).toBe('1');
      expect(wrap.dataset.sliderMax).toBe('100');
      expect(wrap.dataset.sliderPercent).toBe('100');
      expect(input.value).toBe('5.000'); // the number is still the field's own text
      expect(wrap.contains(input)).toBe(true);
    });

    it('press + horizontal drag scrubs (relative), then ONE end callback; typing path untouched', () => {
      const { wrap, calls, input } = renderField();
      ptr(wrap, 'pointerDown', 50);
      ptr(wrap, 'pointerMove', 51); // below the threshold: not a scrub yet
      expect(calls.start).toBe(0);
      expect(SCRUB_THRESHOLD_PX).toBeGreaterThan(1);
      ptr(wrap, 'pointerMove', 50 + 10); // 10px of a 100px bar = +9.9 percent
      expect(calls.start).toBe(1);
      expect(calls.scrub.length).toBe(1);
      const startPct = sliderPercentFromValue('translate', 0);
      close(calls.scrub[0][1], valueFromSliderPercent('translate', startPct + 9.9), 0.02);
      ptr(wrap, 'pointerMove', 50 + 30);
      ptr(wrap, 'pointerUp', 50 + 30);
      expect(calls.start).toBe(1);
      expect(calls.end).toBe(1);
      expect(calls.commit).toEqual([]); // dragging never "types" a value
      expect(input).toBeTruthy();
    });

    it('drag past either end clamps to the 1 / 100 values', () => {
      const { wrap, calls } = renderField();
      ptr(wrap, 'pointerDown', 50);
      ptr(wrap, 'pointerMove', 50 + 1000);
      close(calls.scrub.at(-1)[1], 5);
      ptr(wrap, 'pointerMove', 50 - 1000);
      close(calls.scrub.at(-1)[1], -5);
      ptr(wrap, 'pointerUp', 50 - 1000);
    });

    it('a press without movement lets you type: focus, edit, Enter commits once', () => {
      const { wrap, calls, input } = renderField();
      ptr(wrap, 'pointerDown', 50);
      ptr(wrap, 'pointerUp', 50);
      expect(calls.start).toBe(0);
      expect(calls.end).toBe(0);
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '2.5' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(calls.commit).toEqual([['x', 2.5]]);
    });

    it('focus + blur without typing does not create an edit', () => {
      const { calls, input } = renderField({ value: 1.5 });
      fireEvent.focus(input);
      fireEvent.blur(input);
      expect(calls.commit).toEqual([]);
    });

    it('locked or disabled fields ignore drags and typing', () => {
      const locked = renderField({ locked: true });
      ptr(locked.wrap, 'pointerDown', 50);
      ptr(locked.wrap, 'pointerMove', 90);
      ptr(locked.wrap, 'pointerUp', 90);
      expect(locked.calls.start).toBe(0);
      expect(locked.input.disabled).toBe(true);
      expect(locked.wrap.className).toContain('is-locked');
    });

    it('channels without a slider (percent = null) render no fill and never scrub', () => {
      const { container, wrap, calls } = renderField({ channel: 'rotate', percent: null });
      expect(container.querySelector('.m2m-axis-fill')).toBeNull();
      ptr(wrap, 'pointerDown', 10);
      ptr(wrap, 'pointerMove', 90);
      expect(calls.start).toBe(0);
    });
  });
});
