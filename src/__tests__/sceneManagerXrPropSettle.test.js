import { describe, expect, it, vi } from 'vitest';
import * as THREE from '../library/three.js';
import { SceneManagerXrPropSettle } from '../library/sceneManagerXrPropSettle.js';
import {
  queryWorldColliderSurfaceY,
  raycastWorldCollider,
} from '../library/sceneManagerXrWorldCollider.js';
import { SceneManagerXrTeleport } from '../library/sceneManagerXrTeleport.js';

describe('sceneManagerXrWorldCollider', () => {
  it('returns null surface when no collider mesh is loaded', () => {
    expect(queryWorldColliderSurfaceY({}, 0, 0)).toBeNull();
  });

  it('raycasts a horizontal collider mesh', () => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial(),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.4;
    mesh.updateMatrixWorld(true);

    const sceneManager = { worldColliderMesh: mesh };
    const out = new THREE.Vector3();
    const ray = new THREE.Ray(
      new THREE.Vector3(0, 2, 0),
      new THREE.Vector3(0, -1, 0),
    );
    expect(raycastWorldCollider(sceneManager, ray, out)).toBe(true);
    expect(out.y).toBeCloseTo(0.4, 2);
    expect(queryWorldColliderSurfaceY(sceneManager, 0, 0, 10)).toBeCloseTo(0.4, 2);
  });
});

describe('SceneManagerXrPropSettle', () => {
  it('drops a released prop onto the flat floor without changing grab maps', () => {
    const scene = new THREE.Scene();
    const propsRoot = new THREE.Group();
    scene.add(propsRoot);
    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshBasicMaterial(),
    );
    cube.position.set(0, 1.5, -1);
    propsRoot.add(cube);

    const sceneManager = {
      scene,
      xrLocomotionRig: { position: new THREE.Vector3(0, 0, 0) },
      xrInteraction: { grab: { activeGrabs: new Map() } },
    };
    const settle = new SceneManagerXrPropSettle(sceneManager);
    settle.onReleased(cube);

    for (let i = 0; i < 120; i += 1) {
      settle.update(1 / 60);
    }

    expect(cube.position.y).toBeCloseTo(0.1, 1);
  });
});

describe('SceneManagerXrTeleport collider prefer', () => {
  it('prefers world collider hit over flat floor when aiming', () => {
    const rig = new THREE.Group();
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 1.6, 0);
    const scene = new THREE.Scene();

    const collider = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshBasicMaterial(),
    );
    collider.rotation.x = -Math.PI / 2;
    collider.position.set(0, 0, -4);
    collider.updateMatrixWorld(true);

    const sceneManager = {
      xrLocomotionRig: rig,
      camera,
      scene,
      worldColliderMesh: collider,
      emit: vi.fn(),
    };

    const teleport = new SceneManagerXrTeleport(sceneManager);
    const right = {
      connected: true,
      handedness: 'right',
      axes: [0, 0, 0, -0.9],
      rayOrigin: new THREE.Vector3(0, 1.5, 0),
      rayDirection: new THREE.Vector3(0, -0.35, -1).normalize(),
    };

    teleport.update(right);
    expect(teleport.isAiming()).toBe(true);
    expect(teleport._targetValid).toBe(true);
  });
});
