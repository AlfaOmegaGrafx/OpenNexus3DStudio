/**
 * Format-aware loaders for Task Manager mesh preview cards.
 * The viewport click path already branches on extension (sceneManager.loadModel).
 * Cards used to always GLTFLoader.parse the download, so OBJ jobs failed with
 * `Unexpected token '#', "# https://"... is not valid JSON` (or `v 0.13...`).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { inferModelFileExtensionFromSource } from './taskModelUrl.js';
import { isGaussianSplatExtension } from './sparkSplatManager.js';

const GLB_MAGIC = [0x67, 0x6c, 0x54, 0x46]; // glTF
const SPLAT_EXTS = new Set(['splat', 'spz', 'ksplat', 'sog']);

/**
 * Decode a short ASCII/UTF-8 prefix of a buffer (for magic / header sniffing).
 * @param {ArrayBuffer|Uint8Array} buffer
 * @param {number} [bytes]
 * @returns {string}
 */
export function decodeBufferHead(buffer, bytes = 2048) {
  if (!buffer) return '';
  const arr = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const slice = arr.subarray(0, Math.min(arr.length, bytes));
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(slice);
  } catch {
    return String.fromCharCode(...slice);
  }
}

/**
 * True when a PLY header looks like a 3DGS / Gaussian splat (not a triangle mesh).
 * @param {string} headerText
 * @returns {boolean}
 */
export function isGaussianSplatPlyHeader(headerText) {
  if (!headerText || typeof headerText !== 'string') return false;
  const head = headerText.slice(0, 8192).toLowerCase();
  if (!/(^|\n)\s*ply\b/.test(head)) return false;
  const hasDc = /property\s+\w+\s+f_dc_0/.test(head);
  const hasOpacity = /property\s+\w+\s+opacity/.test(head);
  const hasScale = /property\s+\w+\s+scale_0/.test(head);
  const hasRot = /property\s+\w+\s+rot_0/.test(head);
  return hasDc && hasOpacity && (hasScale || hasRot);
}

function extensionFromContentType(contentType) {
  const type = String(contentType || '').toLowerCase();
  if (!type) return '';
  if (type.includes('gltf-binary') || type.includes('model/gltf+binary')) return 'glb';
  if (type.includes('model/gltf') && !type.includes('binary')) return 'gltf';
  if (type.includes('model/vrm') || type.includes('application/vrm')) return 'vrm';
  if (
    type.includes('wavefront') ||
    type.includes('model/obj') ||
    type.includes('application/obj') ||
    type === 'text/plain'
  ) {
    // text/plain is too broad — only treat as obj when the caller also hinted,
    // or let the buffer sniff decide. Return a soft hint.
    if (type.includes('wavefront') || type.includes('obj')) return 'obj';
    return '';
  }
  if (type.includes('fbx')) return 'fbx';
  if (type.includes('model/ply') || type.includes('application/x-ply') || type.includes('application/ply')) {
    return 'ply';
  }
  if (type.includes('splat')) return 'splat';
  return '';
}

function sniffBufferFormat(buffer) {
  if (!buffer || buffer.byteLength < 4) return '';
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (
    bytes[0] === GLB_MAGIC[0] &&
    bytes[1] === GLB_MAGIC[1] &&
    bytes[2] === GLB_MAGIC[2] &&
    bytes[3] === GLB_MAGIC[3]
  ) {
    return 'glb';
  }
  // FBX binary
  const fbxHead = decodeBufferHead(bytes, 22);
  if (fbxHead.startsWith('Kaydara FBX Binary')) return 'fbx';
  const text = decodeBufferHead(bytes, 2048);
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  if (/^ply(\s|$)/i.test(trimmed) || trimmed.startsWith('ply\n') || trimmed.startsWith('ply\r')) {
    return isGaussianSplatPlyHeader(text) ? 'splat' : 'ply';
  }
  if (/^(#|v\s|vn\s|vt\s|vp\s|o\s|g\s|s\s|f\s|mtllib\s|usemtl\s)/.test(trimmed)) {
    return 'obj';
  }
  if (trimmed.startsWith('; FBX')) return 'fbx';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    if (/"asset"\s*:/.test(trimmed) || /"meshes"\s*:/.test(trimmed)) return 'gltf';
  }
  return '';
}

/**
 * Resolve the preview format the same way the viewport does (extension hint)
 * plus Content-Type and magic/header bytes so bare `/jobs/{id}/download` URLs work.
 *
 * @param {{ buffer?: ArrayBuffer|Uint8Array, url?: string, contentType?: string, fileExtension?: string }} [input]
 * @returns {string} glb|gltf|vrm|obj|fbx|ply|splat|spz|ksplat|sog|'' 
 */
export function inferPreviewMeshFormat(input = {}) {
  const { buffer, url, contentType, fileExtension } = input;
  const hinted = String(fileExtension || inferModelFileExtensionFromSource(url || '') || '')
    .toLowerCase()
    .replace(/^\./, '');
  const fromType = extensionFromContentType(contentType);
  const sniffed = sniffBufferFormat(buffer);

  // Bytes / Content-Type win over a missing or generic hint (bare /download).
  if (sniffed) {
    // If the hint says splat/ply, prefer splat when the header agrees.
    if (hinted === 'ply' && sniffed === 'splat') return 'splat';
    return sniffed;
  }
  if (fromType === 'ply' && (hinted === 'splat' || isGaussianSplatExtension(hinted))) {
    return hinted || 'splat';
  }
  if (fromType) return fromType;
  if (hinted === 'ply' && buffer) {
    return isGaussianSplatPlyHeader(decodeBufferHead(buffer)) ? 'splat' : 'ply';
  }
  if (hinted) return hinted;
  return '';
}

/**
 * Parse downloaded bytes into a THREE.Object3D (or a splat descriptor).
 * Never feeds OBJ/PLY/FBX into GLTFLoader (which JSON.parses glTF).
 *
 * @param {ArrayBuffer|Uint8Array} buffer
 * @param {string} format
 * @returns {Promise<{ root: import('three').Object3D, format: string } | { splatBuffer: ArrayBuffer, format: string }>}
 */
export function parsePreviewMeshBuffer(buffer, format) {
  const kind = String(format || '').toLowerCase();
  if (!buffer || buffer.byteLength < 4) {
    return Promise.reject(new Error('Empty mesh download'));
  }
  let ab;
  if (typeof ArrayBuffer !== 'undefined' && buffer instanceof ArrayBuffer) {
    ab = buffer;
  } else if (ArrayBuffer.isView(buffer)) {
    ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  } else if (buffer.buffer) {
    const offset = buffer.byteOffset || 0;
    ab = buffer.buffer.slice(offset, offset + (buffer.byteLength || buffer.buffer.byteLength));
  } else {
    ab = buffer;
  }

  if (kind === 'splat' || SPLAT_EXTS.has(kind) || isGaussianSplatExtension(kind)) {
    return Promise.resolve({ splatBuffer: ab, format: kind === 'ply' ? 'splat' : kind || 'splat' });
  }

  if (kind === 'glb' || kind === 'gltf' || kind === 'vrm' || kind === '') {
    // Unknown format: only use GLTF after sniff rejected OBJ/PLY. Caller should pass a format.
    if (kind === '') {
      const retry = inferPreviewMeshFormat({ buffer: ab });
      if (retry && retry !== 'glb' && retry !== 'gltf' && retry !== 'vrm') {
        return parsePreviewMeshBuffer(ab, retry);
      }
    }
    return new Promise((resolve, reject) => {
      const loader = new GLTFLoader();
      loader.parse(
        ab.slice(0),
        '',
        (gltf) => resolve({ root: gltf.scene, format: kind || 'glb' }),
        reject,
      );
    });
  }

  if (kind === 'obj') {
    const text = new TextDecoder('utf-8').decode(ab);
    const root = new OBJLoader().parse(text);
    root.name = 'task-mesh-preview-obj';
    return Promise.resolve({ root, format: 'obj' });
  }

  if (kind === 'fbx') {
    const root = new FBXLoader().parse(ab, '');
    root.name = 'task-mesh-preview-fbx';
    return Promise.resolve({ root, format: 'fbx' });
  }

  if (kind === 'ply') {
    const geometry = new PLYLoader().parse(ab);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color: 0xc8c8c8,
      metalness: 0.05,
      roughness: 0.85,
      vertexColors: Boolean(geometry.getAttribute('color')),
    });
    const mesh = new THREE.Mesh(geometry, material);
    const root = new THREE.Group();
    root.name = 'task-mesh-preview-ply';
    root.add(mesh);
    return Promise.resolve({ root, format: 'ply' });
  }

  return Promise.reject(new Error(`Unsupported preview format: ${kind || 'unknown'}`));
}
