import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  attachScaredGhostCapsule,
  createViewpointGhostCapsule,
} from '../library/spacetimePresenceViewpoint.js';

describe('scared-ghost walker capsule', () => {
  it('puts the same face on a body walker and a viewpoint walker', () => {
    const body = new THREE.Group();
    attachScaredGhostCapsule(body, 'peer-a');
    const parent = new THREE.Group();
    const view = createViewpointGhostCapsule(parent, 'peer-a');

    const bodyFace = body.getObjectByName('ScaredGhostFace');
    const viewFace = view.getObjectByName('ScaredGhostFace');
    expect(bodyFace?.isMesh).toBe(true);
    expect(viewFace?.isMesh).toBe(true);
    expect(bodyFace.material.map).toBe(viewFace.material.map);
    expect(body.children.some((child) => child.geometry?.type === 'CapsuleGeometry')).toBe(true);
    expect(view.children.some((child) => child.geometry?.type === 'CapsuleGeometry')).toBe(true);
  });
});
