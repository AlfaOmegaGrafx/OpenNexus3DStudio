/**
 * Route player-layer .ply files by content: Gaussian splat → Spark, triangle mesh →
 * THREE.Mesh (PLYLoader), XYZ(+RGB) point cloud → THREE.Points. Previously every
 * .ply went to Spark, so mesh/point PLYs never became editable meshes.
 */
import * as THREE from './three.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { classifyPlyHeader } from './viewportObjectTransform.js';

const SNIFF_BYTES = 4096;

/**
 * @param {File|Blob|string} source
 * @returns {Promise<'gaussian'|'mesh'|'points'|'unknown'>}
 */
export async function sniffPlyKind(source) {
  try {
    let bytes;
    if (typeof Blob !== 'undefined' && source instanceof Blob) {
      bytes = await source.slice(0, SNIFF_BYTES).arrayBuffer();
    } else if (typeof source === 'string') {
      const res = await fetch(source, { headers: { Range: `bytes=0-${SNIFF_BYTES - 1}` } });
      if (!res.ok && res.status !== 206) return 'unknown';
      const reader = res.body?.getReader?.();
      if (reader) {
        const chunks = [];
        let total = 0;
        while (total < SNIFF_BYTES) {
          const { value, done } = await reader.read();
          if (done) break;
          chunks.push(value);
          total += value.byteLength;
        }
        reader.cancel?.().catch?.(() => {});
        const merged = new Uint8Array(Math.min(total, SNIFF_BYTES));
        let off = 0;
        for (const c of chunks) {
          const take = Math.min(c.byteLength, merged.length - off);
          merged.set(c.subarray(0, take), off);
          off += take;
          if (off >= merged.length) break;
        }
        bytes = merged.buffer;
      } else {
        bytes = (await res.arrayBuffer()).slice(0, SNIFF_BYTES);
      }
    } else {
      return 'unknown';
    }
    const text = new TextDecoder('latin1').decode(new Uint8Array(bytes));
    return classifyPlyHeader(text);
  } catch (err) {
    console.warn('[PLY] header sniff failed, defaulting to splat loader:', err?.message || err);
    return 'unknown';
  }
}

/**
 * Load a triangle-mesh or point-cloud PLY as a normal THREE object.
 * @param {File|Blob|string} source
 * @param {'mesh'|'points'} kind
 * @returns {Promise<THREE.Group>}
 */
export async function loadPlyObject(source, kind) {
  let url = source;
  let objectUrl = null;
  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    objectUrl = URL.createObjectURL(source);
    url = objectUrl;
  }
  try {
    const geometry = await new PLYLoader().loadAsync(url);
    const hasColor = Boolean(geometry.getAttribute('color'));
    let child;
    if (kind === 'mesh' && geometry.index) {
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
      child = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: hasColor ? 0xffffff : 0xb0b0b0,
          vertexColors: hasColor,
          roughness: 0.8,
          metalness: 0,
          side: THREE.DoubleSide,
        }),
      );
    } else {
      geometry.computeBoundingSphere();
      const r = geometry.boundingSphere?.radius || 1;
      child = new THREE.Points(
        geometry,
        new THREE.PointsMaterial({
          size: Math.max(0.002, r / 300),
          vertexColors: hasColor,
          color: hasColor ? 0xffffff : 0xcccccc,
          sizeAttenuation: true,
        }),
      );
      child.userData.isPointCloud = true;
    }
    const name = typeof source === 'string'
      ? decodeURIComponent(source.split('?')[0].split('/').pop() || 'ply')
      : source?.name || 'ply';
    child.name = name;
    const group = new THREE.Group();
    group.name = name;
    group.userData.sourceFormat = kind === 'mesh' ? 'ply-mesh' : 'ply-points';
    group.add(child);
    return group;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
