import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  applyWeightBrush,
  heatmapRgb,
  readBoneInfluence,
  restoreVertexInfluence,
} from '../library/skinWeightBrush.js';
import { SceneManagerMesh2MotionAdjuster } from '../library/sceneManagerMesh2MotionAdjuster.js';
import { SceneManagerSkinWeightBrush } from '../library/sceneManagerSkinWeightBrush.js';

describe('skin weight brush', () => {
  it('binds vertices inside the brush fully to the chosen bone and leaves the rest', () => {
    const stride = 4;
    const index = new Uint16Array([
      0, 1, 0, 0,
      2, 0, 0, 0,
    ]);
    const weight = new Float32Array([
      0.25, 0.75, 0, 0,
      1, 0, 0, 0,
    ]);
    const positions = new Float32Array([
      0, 0, 0,
      1, 0, 0,
    ]);

    const changed = applyWeightBrush({
      indexArray: index,
      weightArray: weight,
      positions,
      hitX: 0,
      hitY: 0,
      hitZ: 0,
      radius: 0.2,
      boneIndex: 5,
      stride,
    });

    expect(changed).toHaveLength(1);
    expect(readBoneInfluence(index, weight, 0, 5, stride)).toBe(1);
    expect(readBoneInfluence(index, weight, 0, 1, stride)).toBe(0);
    expect(readBoneInfluence(index, weight, 1, 2, stride)).toBe(1);

    restoreVertexInfluence(index, weight, changed[0], stride);
    expect(readBoneInfluence(index, weight, 0, 1, stride)).toBeCloseTo(0.75);
  });

  it('shows none as blue and full influence as red', () => {
    const none = heatmapRgb(0);
    const partial = heatmapRgb(0.5);
    const full = heatmapRgb(1);
    expect(none[2]).toBeGreaterThan(none[0]);
    expect(partial[0]).toBeGreaterThan(0.9);
    expect(partial[1]).toBeGreaterThan(0.8);
    expect(full[0]).toBeGreaterThan(full[2]);
  });

  it('does not clear the selection when the brush is on and the click misses the mesh', () => {
    const host = document.createElement('div');
    Object.defineProperty(host, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }),
    });
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 0, 5);
    const sm = {
      camera,
      raycaster: null,
      container: null,
      sceneHostElement: host,
      renderer: { domElement: host },
      currentModel: null,
      boneHelpers: [],
      renderMode: 'solid',
      emit: vi.fn(),
      deselectBone: vi.fn(),
      deselectAllBones: vi.fn(),
      selectBone: vi.fn(),
      setRenderMode: vi.fn(),
      scene: new THREE.Scene(),
      controls: { enabled: true, target: new THREE.Vector3(), update: vi.fn() },
      skinWeightBrush: { enabled: true },
    };
    const adjuster = new SceneManagerMesh2MotionAdjuster(sm);
    adjuster.detach = vi.fn();
    adjuster.handleViewportClick({
      clientX: 50,
      clientY: 50,
      stopPropagation: vi.fn(),
    });
    expect(adjuster.detach).not.toHaveBeenCalled();

    adjuster.handleViewportDoubleClick({
      clientX: 50,
      clientY: 50,
      stopPropagation: vi.fn(),
      preventDefault: vi.fn(),
    });
    expect(sm.setRenderMode).not.toHaveBeenCalled();
  });

  it('paint mode turns camera controls off and camera mode turns them on', () => {
    const controls = { enabled: true };
    const brush = new SceneManagerSkinWeightBrush({
      controls,
      on: () => {},
      off: () => {},
      emit: () => {},
    });
    brush.enabled = true;
    brush.setPaintArmed(true);
    expect(controls.enabled).toBe(false);
    brush.setPaintArmed(false);
    expect(controls.enabled).toBe(true);
  });
});
