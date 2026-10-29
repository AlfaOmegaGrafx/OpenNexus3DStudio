/**
 * Uploaded Clothing Studio pictures must survive a refresh.
 * A blob: URL dies with the page. The clothed-preview split then fails to fetch,
 * and the coat, gloves, belt, and shin guards never get a mesh.
 */
const DB_NAME = 'opennexus-studio-uploads';
const STORE = 'files';
const memory = new Map();

export function isStudioUploadUrl(url) {
  return typeof url === 'string' && url.startsWith('studio-upload:');
}

const DROPPED_IMAGE = /\.(png|jpe?g|webp)$/i;

/** The first png, jpeg, or webp in a file drop. */
export function studioDroppedImageFile(dataTransfer) {
  const files = Array.from(dataTransfer?.files || []);
  return (
    files.find((file) => {
      const type = String(file?.type || '').toLowerCase();
      if (type === 'image/png' || type === 'image/jpeg' || type === 'image/webp') return true;
      return DROPPED_IMAGE.test(String(file?.name || ''));
    }) || null
  );
}

/** Card handlers so a picture can be dropped onto the fully clothed preview. */
export function studioImageDropHandlers(onUpload) {
  if (typeof onUpload !== 'function') return {};
  const allow = (event) => {
    const types = event.dataTransfer?.types;
    const list = types ? Array.from(types) : [];
    if (!list.includes('Files')) return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };
  return {
    onDragEnter: allow,
    onDragOver: (event) => {
      if (!allow(event)) return;
      event.dataTransfer.dropEffect = 'copy';
    },
    onDrop: (event) => {
      if (!allow(event)) return;
      const file = studioDroppedImageFile(event.dataTransfer);
      if (file) onUpload(file);
    },
  };
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(id, blob) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(blob, id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

function idbGet(id) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      }),
  );
}

const MESH_EXT = new Set(['.glb', '.gltf', '.vrm']);

function fileExt(name) {
  const base = String(name || '').toLowerCase();
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot) : '';
}

/** A glTF document has a rig when it has a skin or a VRM humanoid. */
export function gltfDocumentHasRig(doc) {
  if (!doc || typeof doc !== 'object') return false;
  if (Array.isArray(doc.skins) && doc.skins.length > 0) return true;
  if (doc.extensions?.VRM || doc.extensions?.VRMC_vrm) return true;
  const used = Array.isArray(doc.extensionsUsed) ? doc.extensionsUsed : [];
  return used.some((name) => /vrm/i.test(String(name)));
}

function gltfJsonFromBuffer(buffer, ext) {
  const bytes = new Uint8Array(buffer);
  if (ext === '.gltf' || bytes[0] === 0x7b) {
    return new TextDecoder().decode(bytes);
  }
  const view = new DataView(buffer);
  if (view.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) return null;
  const chunkLen = view.getUint32(12, true);
  if (chunkLen <= 0 || 20 + chunkLen > view.byteLength) return null;
  return new TextDecoder().decode(bytes.subarray(20, 20 + chunkLen));
}

/**
 * @param {File} file
 * @returns {Promise<{ ok: true, hasRig: boolean } | { ok: false, reason: string }>}
 */
export async function inspectMeshFile(file) {
  const ext = fileExt(file?.name);
  if (!MESH_EXT.has(ext)) {
    return { ok: false, reason: 'Use a GLB, GLTF, or VRM file.' };
  }
  if (ext === '.vrm') return { ok: true, hasRig: true };
  let text = null;
  try {
    text = gltfJsonFromBuffer(await file.arrayBuffer(), ext);
  } catch {
    text = null;
  }
  if (!text) return { ok: false, reason: 'That file is not a readable mesh.' };
  try {
    return { ok: true, hasRig: gltfDocumentHasRig(JSON.parse(text)) };
  } catch {
    return { ok: false, reason: 'That file is not a readable mesh.' };
  }
}

async function saveStudioUploadLocal(file) {
  const id =
    globalThis.crypto?.randomUUID?.() ||
    `up_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const blob = file instanceof Blob ? file : new Blob([file]);
  if (typeof indexedDB === 'undefined') memory.set(id, blob);
  else await idbPut(id, blob);
  return `studio-upload:${id}`;
}

/**
 * Store an upload where Chrome and the in-app browser can both read it.
 * Falls back to this browser's IndexedDB if the dev server is not ready.
 * @param {Blob|File} file
 * @returns {Promise<string>}
 */
export async function saveStudioUpload(file) {
  const name = typeof file?.name === 'string' && file.name.trim() ? file.name.trim() : 'upload.bin';
  try {
    const res = await fetch('/__studio_upload', {
      method: 'POST',
      headers: { 'X-Filename': name },
      body: file,
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.url === 'string' && data.url.startsWith('/studio-uploads/')) {
        return data.url;
      }
    }
  } catch {
    /* dev server has not picked up the upload route yet */
  }
  return saveStudioUploadLocal(file);
}

/** @param {string} url @returns {Promise<Blob|null>} */
export async function readStudioUpload(url) {
  if (!isStudioUploadUrl(url)) return null;
  const id = url.slice('studio-upload:'.length);
  if (!id) return null;
  if (typeof indexedDB === 'undefined') return memory.get(id) || null;
  try {
    return (await idbGet(id)) || memory.get(id) || null;
  } catch {
    return memory.get(id) || null;
  }
}

/**
 * Object URL for a stored upload. Other URLs pass through.
 * @param {string|null|undefined} url
 * @returns {Promise<string|null>}
 */
export async function resolveStudioUploadUrl(url) {
  if (!isStudioUploadUrl(url)) return url || null;
  const blob = await readStudioUpload(url);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}
