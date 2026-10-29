/**
 * Lab cross-device continuity — shared DGX snapshot for Clothing / Companion / XR Lab / viewport.
 * Same trust model as Task Manager: devices sharing VITE_API_ENDPOINT share room `lan`.
 */

import { ensureAbsoluteUrl, normalizeApiBaseUrl } from './taskManager.js';

export const LAB_CONTINUITY_VERSION = 1;
export const LAB_CONTINUITY_CLIENT_KEY = 'opennexus.labContinuity.clientId';
export const LAB_CONTINUITY_EVENT = 'opennexus.labContinuity.snapshot';
export const DEFAULT_LAB_CONTINUITY_ROOM = 'lan';

const MAX_SNAPSHOT_CHARS = 480_000;
const PUBLISH_DEBOUNCE_MS = 600;
const PULL_INTERVAL_MS = 4000;
const SELF_ECHO_MS = 4000;

/** @type {string|null} */
let cachedClientId = null;
/** @type {object|null} */
let localSnapshot = null;
/** @type {ReturnType<typeof setTimeout>|null} */
let publishTimer = null;
/** @type {ReturnType<typeof setInterval>|null} */
let pullTimer = null;
/** @type {number} */
let lastSelfPublishAt = 0;
/** @type {boolean} */
let applyingRemote = false;
/** Gate publishes until first pull finishes (stops headset stale LS from overwriting PC). */
let publishEnabled = false;
/** @type {Record<string, Function>|null} */
let adapters = null;

export function getLabContinuityRoom() {
  const fromEnv = String(import.meta.env.VITE_LAB_CONTINUITY_ROOM || '').trim();
  if (fromEnv) return fromEnv.slice(0, 64);
  return DEFAULT_LAB_CONTINUITY_ROOM;
}

export function getLabContinuityClientId() {
  if (cachedClientId) return cachedClientId;
  if (typeof localStorage === 'undefined') {
    cachedClientId = `client_${Date.now().toString(36)}`;
    return cachedClientId;
  }
  try {
    let id = localStorage.getItem(LAB_CONTINUITY_CLIENT_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `client_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(LAB_CONTINUITY_CLIENT_KEY, id);
    }
    cachedClientId = id;
    return id;
  } catch {
    cachedClientId = `client_${Date.now().toString(36)}`;
    return cachedClientId;
  }
}

function apiBase() {
  return ensureAbsoluteUrl(
    normalizeApiBaseUrl(import.meta.env.VITE_API_ENDPOINT || ''),
  ).replace(/\/$/, '');
}

function continuityUrl(room = getLabContinuityRoom()) {
  const base = apiBase();
  if (!base) return '';
  return `${base}/api/v1/lab-continuity/${encodeURIComponent(room)}`;
}

export function emptyLabContinuitySnapshot() {
  return {
    version: LAB_CONTINUITY_VERSION,
    updatedAt: null,
    clientId: getLabContinuityClientId(),
    route: typeof window !== 'undefined' ? window.location.pathname : '/',
    viewport: { jobId: null, meshUrl: null, label: null },
    clothing: null,
    companion: null,
    xrLab: { worldJob: null, worldManifest: null },
    studioProgress: null,
  };
}

/** Keep only HTTP(S), absolute app paths, or a stored upload id — never blob/file. */
export function sanitizeContinuityUrl(url) {
  if (typeof url !== 'string') return null;
  let trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('file:')) return null;
  if (trimmed.startsWith('studio-upload:')) return trimmed;
  // Both PC + headset resolve via their own Vite proxy — drop Surface-only prefix.
  trimmed = trimmed.replace(/^\/__dev_dgx_proxy(?=\/)/, '');
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) return trimmed;
  return null;
}

/**
 * URL safe to save with the studio snapshot.
 * A blob: link dies on refresh and the card then says "Failed to fetch".
 * @param {unknown} url
 * @returns {string|null}
 */
function continuityAssetUrl(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('file:')) return null;
  return sanitizeContinuityUrl(trimmed) || trimmed;
}

/**
 * Fingerprint Clothing Auto-rig (+ mesh) job ids for stale-overwrite guards.
 * @param {{ workspaces?: object[] }|null|undefined} clothing
 */
export function clothingJobsFingerprint(clothing) {
  const parts = [];
  for (const ws of clothing?.workspaces || []) {
    for (const n of ws?.project?.nodes || []) {
      const kind = n?.kind || '';
      if (!['auto_rigging', 'image_to_3d', 'export_asset', 'appearance_clothing'].includes(kind)) {
        continue;
      }
      const d = n.data || {};
      parts.push(
        `${kind}:${d.jobId || ''}:${sanitizeContinuityUrl(d.meshUrl) || d.meshUrl || ''}`,
      );
      if (Array.isArray(d.results)) {
        for (const r of d.results) {
          parts.push(`r:${r?.jobId || ''}:${sanitizeContinuityUrl(r?.meshUrl) || ''}`);
        }
      }
    }
  }
  return parts.sort().join('|');
}

/**
 * Prefer Auto-rig / export mesh as the shared viewport target.
 * @param {{ activeId?: string, workspaces?: object[] }|null|undefined} clothing
 */
export function viewportFromClothingStore(clothing) {
  if (!clothing?.workspaces?.length) return null;
  const active =
    clothing.workspaces.find((w) => w.id === clothing.activeId) || clothing.workspaces[0];
  const nodes = active?.project?.nodes || [];
  const rig = nodes.find((n) => n.kind === 'auto_rigging' && (n.data?.jobId || n.data?.meshUrl));
  const exp = nodes.find((n) => n.kind === 'export_asset' && (n.data?.jobId || n.data?.meshUrl));
  const mesh = nodes.find((n) => n.kind === 'image_to_3d' && (n.data?.jobId || n.data?.meshUrl));
  const src = rig || exp || mesh;
  if (!src) return null;
  const meshUrl = sanitizeContinuityUrl(src.data?.meshUrl);
  const jobId = src.data?.jobId || null;
  if (!jobId && !meshUrl) return null;
  return {
    jobId: jobId || null,
    meshUrl,
    label: src.kind || null,
  };
}

/**
 * Strip Clothing workspace store for cross-device sync (no mesh bytes / huge results).
 * @param {{ activeId?: string, workspaces?: object[] }|null|undefined} store
 */
export function stripClothingWorkspacesForContinuity(store) {
  if (!store?.workspaces?.length) return null;
  const workspaces = store.workspaces.map((ws) => {
    const project = ws.project || {};
    const nodes = Array.isArray(project.nodes)
      ? project.nodes.map((n) => stripStudioNode(n))
      : [];
    const projectData = project.data && typeof project.data === 'object' ? project.data : {};
    const data = {};
    for (const key of ['clothingText', 'headJobId', 'headSplatUrl', 'faceSelfieName', 'freshRunStartedAt']) {
      if (projectData[key] != null && projectData[key] !== '') data[key] = projectData[key];
    }
    return {
      id: ws.id,
      name: ws.name || project.name || 'Workspace',
      createdAt: ws.createdAt || null,
      project: {
        id: project.id,
        name: project.name,
        templateId: project.templateId,
        data,
        nodes,
        edges: Array.isArray(project.edges) ? project.edges : [],
      },
    };
  });
  return {
    activeId: store.activeId || workspaces[0]?.id || null,
    workspaces,
  };
}

const CLOTHING_SETTINGS_NODE_KEYS = ['promptOptions', 'clothingText', 'modelPreference', 'editPrompt'];
const CLOTHING_SETTINGS_PROJECT_KEYS = [
  'clothingText',
  'headJobId',
  'headSplatUrl',
  'faceSelfieName',
  'freshRunStartedAt',
];

/**
 * A refresh pulls the last cross-device snapshot. Older snapshots omitted
 * image options and the clothing list. Keep those from the tab that already
 * has them.
 * @param {object|null|undefined} remoteClothing
 * @param {{ workspaces?: object[] }|null|undefined} localStore
 */
export function keepLocalClothingSettings(remoteClothing, localStore) {
  if (!remoteClothing?.workspaces?.length) return remoteClothing;
  const localById = new Map((localStore?.workspaces || []).map((ws) => [ws.id, ws]));
  return {
    ...remoteClothing,
    workspaces: remoteClothing.workspaces.map((ws) => {
      const localProject = localById.get(ws.id)?.project;
      const remoteProject = ws.project || {};
      if (!localProject) return ws;
      const data = { ...(remoteProject.data || {}) };
      const localData = localProject.data || {};
      const remoteFresh = data.freshRunStartedAt || '';
      for (const key of CLOTHING_SETTINGS_PROJECT_KEYS) {
        if ((data[key] == null || data[key] === '') && localData[key]) {
          data[key] = localData[key];
        }
      }
      const localNodes = Array.isArray(localProject.nodes) ? localProject.nodes : [];
      let nodes = (remoteProject.nodes || []).map((node) => {
        const localNode =
          localNodes.find((n) => n.id === node.id) ||
          localNodes.find((n) => n.kind && n.kind === node.kind);
        if (!localNode?.data) return node;
        const nextData = { ...(node.data || {}) };
        for (const key of CLOTHING_SETTINGS_NODE_KEYS) {
          if (nextData[key] == null && localNode.data[key] != null) {
            nextData[key] = localNode.data[key];
          }
        }
        return { ...node, data: nextData };
      });
      // A torn-off window can reload a snapshot that lost this run's mark, or
      // that still has the morning jobs. Keep the local cards in that case.
      // A newer mark is a cleared run: take those empty cards.
      const remoteFreshMs = Date.parse(remoteFresh || '');
      const localFreshMs = Date.parse(localData.freshRunStartedAt || '');
      const remoteRunIsNewer =
        Number.isFinite(remoteFreshMs) &&
        Number.isFinite(localFreshMs) &&
        remoteFreshMs > localFreshMs;
      if (
        localData.freshRunStartedAt &&
        remoteFresh !== localData.freshRunStartedAt &&
        !remoteRunIsNewer
      ) {
        data.freshRunStartedAt = localData.freshRunStartedAt;
        if (localNodes.length) nodes = localNodes;
      }
      return { ...ws, project: { ...remoteProject, data, nodes } };
    }),
  };
}

function stripStudioNode(node) {
  if (!node || typeof node !== 'object') return node;
  const data = node.data && typeof node.data === 'object' ? node.data : {};
  const keepKeys = [
    'prompt',
    'editPrompt',
    'clothingEditPrompt',
    'jobId',
    'garbedJobId',
    'imageJobId',
    'meshJobId',
    'status',
    'displayStatus',
    'statusMessage',
    'startedAt',
    'completedAt',
    'imageUrl',
    'imageSource',
    'locked',
    'garbedImageUrl',
    'garbedImageSource',
    'garbedLocked',
    'garbedJobId',
    'garbedTaskId',
    'garbedStatusMessage',
    'garbedStartedAt',
    'garbedCompletedAt',
    'meshUrl',
    'inputMeshUrl',
    'inputMeshJobId',
    'model',
    'modelPreference',
    'rigMode',
    'promptOptions',
    'clothingText',
    'appearance_slot',
    'clothing_label',
    'accessories',
    'results',
  ];
  /** @type {Record<string, unknown>} */
  const slim = {};
  for (const key of keepKeys) {
    if (data[key] === undefined) continue;
    if (key === 'results' && Array.isArray(data.results)) {
      slim.results = data.results.map((r) => stripResultEntry(r)).filter(Boolean);
      continue;
    }
    if ((key === 'imageUrl' || key === 'garbedImageUrl' || key === 'meshUrl' || key === 'inputMeshUrl') && typeof data[key] === 'string') {
      slim[key] = continuityAssetUrl(data[key]);
      continue;
    }
    if (typeof data[key] === 'string' && data[key].length > 8000) {
      slim[key] = String(data[key]).slice(0, 8000);
      continue;
    }
    slim[key] = data[key];
  }
  return {
    id: node.id,
    type: node.type,
    kind: node.kind,
    status: node.status || data.status || undefined,
    position: node.position,
    data: slim,
  };
}

function stripResultEntry(r) {
  if (!r || typeof r !== 'object') return null;
  return {
    jobId: r.jobId || null,
    imageJobId: r.imageJobId || null,
    meshJobId: r.meshJobId || null,
    label: r.label || null,
    objectName: r.objectName || null,
    imageUrl: continuityAssetUrl(r.imageUrl),
    meshUrl: continuityAssetUrl(r.meshUrl),
    traitUrl: continuityAssetUrl(r.traitUrl),
    clothing_label: r.clothing_label || null,
    appearance_slot: r.appearance_slot || null,
    imageSource: r.imageSource || null,
    status: r.status || null,
    statusMessage: r.statusMessage || null,
    startedAt: r.startedAt || null,
    completedAt: r.completedAt || null,
  };
}

/**
 * @param {Partial<object>} partial
 * @param {object} [base]
 */
export function mergeLabContinuitySnapshot(partial, base = localSnapshot || emptyLabContinuitySnapshot()) {
  const next = {
    ...base,
    ...partial,
    version: LAB_CONTINUITY_VERSION,
    clientId: getLabContinuityClientId(),
    route:
      partial.route ||
      (typeof window !== 'undefined' ? window.location.pathname : base.route),
    viewport: {
      ...(base.viewport || {}),
      ...(partial.viewport || {}),
    },
    xrLab: {
      ...(base.xrLab || {}),
      ...(partial.xrLab || {}),
    },
  };
  if (partial.clothing !== undefined) next.clothing = partial.clothing;
  if (partial.companion !== undefined) next.companion = partial.companion;
  if (partial.studioProgress !== undefined) next.studioProgress = partial.studioProgress;
  return next;
}

/**
 * @param {string|null|undefined} source
 * @param {{ jobId?: string|null, label?: string|null }} [opts]
 */
export function viewportFromLoadedSource(source, opts = {}) {
  const meshUrl = sanitizeContinuityUrl(typeof source === 'string' ? source : null);
  let jobId = opts.jobId || null;
  if (!jobId && meshUrl) {
    const m = meshUrl.match(/\/jobs\/([^/]+)\/(?:download|thumbnail)/i);
    if (m) jobId = m[1];
  }
  return {
    jobId: jobId || null,
    meshUrl,
    label: opts.label || null,
  };
}

export function companionFromHandoff(handoff) {
  if (!handoff || typeof handoff !== 'object') return null;
  const url = sanitizeContinuityUrl(handoff.vrm?.url);
  const pc = handoff.personalityContext || {};
  if (!url && !pc.rolePrompt && !pc.title && !pc.author) return null;
  return {
    vrmUrl: url,
    rolePrompt: typeof pc.rolePrompt === 'string' ? pc.rolePrompt : '',
    title: typeof pc.title === 'string' ? pc.title : '',
    author: typeof pc.author === 'string' ? pc.author : '',
  };
}

export function setLabContinuityAdapters(next) {
  if (!next || typeof next !== 'object') return;
  adapters = { ...(adapters || {}), ...next };
}

export function isApplyingLabContinuity() {
  return applyingRemote;
}

export function isLabContinuityPublishEnabled() {
  return publishEnabled;
}

/**
 * Debounced publish of a partial snapshot merge.
 * @param {Partial<object>} partial
 */
export function publishLabContinuity(partial) {
  if (applyingRemote) return;
  // Clothing is gated until first pull (avoids headset stale LS overwrite).
  // Progress + viewport may publish immediately.
  if (!publishEnabled && partial?.clothing != null) return;
  localSnapshot = mergeLabContinuitySnapshot(partial, localSnapshot || emptyLabContinuitySnapshot());
  // Clothing Studio cards sync via `clothing` — never copy auto-rig into the 3D viewport.
  if (publishTimer) clearTimeout(publishTimer);
  publishTimer = setTimeout(() => {
    publishTimer = null;
    void flushPublishLabContinuity();
  }, PUBLISH_DEBOUNCE_MS);
}

async function flushPublishLabContinuity() {
  const url = continuityUrl();
  if (!url || !localSnapshot) return;

  // Refuse to clobber a newer remote Clothing fingerprint with stale localStorage.
  try {
    const remote = await pullLabContinuity();
    if (remote?.clothing && localSnapshot.clothing) {
      const remoteFp = clothingJobsFingerprint(remote.clothing);
      const localFp = clothingJobsFingerprint(localSnapshot.clothing);
      const remoteAt = Date.parse(remote.updatedAt || '') || 0;
      const localAt = Date.parse(localSnapshot.updatedAt || '') || 0;
      if (
        remoteFp &&
        localFp &&
        remoteFp !== localFp &&
        remoteAt >= localAt &&
        remote.clientId !== getLabContinuityClientId()
      ) {
        console.info('[lab-continuity] skip stale clothing publish', {
          remoteFp: remoteFp.slice(0, 80),
          localFp: localFp.slice(0, 80),
        });
        // Adopt remote instead of overwriting.
        if (shouldApplyRemoteSnapshot(remote, { updatedAt: null })) {
          await applyLabContinuitySnapshot(remote);
        }
        return;
      }
    }
  } catch {
    /* proceed with publish */
  }

  const body = {
    ...localSnapshot,
    updatedAt: new Date().toISOString(),
    clientId: getLabContinuityClientId(),
  };
  const raw = JSON.stringify(body);
  if (raw.length > MAX_SNAPSHOT_CHARS) {
    console.warn('[lab-continuity] snapshot too large; skipping publish', raw.length);
    return;
  }
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: raw,
    });
    if (!res.ok) {
      console.warn('[lab-continuity] publish failed', res.status);
      return;
    }
    const json = await res.json().catch(() => ({}));
    if (json?.updatedAt) body.updatedAt = json.updatedAt;
    localSnapshot = body;
    lastSelfPublishAt = Date.now();
  } catch (err) {
    console.warn('[lab-continuity] publish error', err?.message || err);
  }
}

/**
 * @returns {Promise<object|null>}
 */
export async function pullLabContinuity() {
  const url = continuityUrl();
  if (!url) return null;
  try {
    const res = await fetch(url, { method: 'GET' });
    if (res.status === 404) return null;
    if (!res.ok) {
      console.warn('[lab-continuity] pull failed', res.status);
      return null;
    }
    return await res.json();
  } catch (err) {
    console.warn('[lab-continuity] pull error', err?.message || err);
    return null;
  }
}

/**
 * @param {object|null|undefined} remote
 * @param {object|null|undefined} local
 */
export function shouldApplyRemoteSnapshot(remote, local = localSnapshot) {
  if (!remote || typeof remote !== 'object') return false;
  const remoteAt = Date.parse(remote.updatedAt || '') || 0;
  if (!remoteAt) return false;
  if (remote.clientId && remote.clientId === getLabContinuityClientId()) {
    if (Date.now() - lastSelfPublishAt < SELF_ECHO_MS) return false;
  }
  const localAt = Date.parse(local?.updatedAt || '') || 0;
  if (remoteAt > localAt) return true;
  // Same clock but Clothing jobs advanced on another device.
  if (
    remote.clothing &&
    clothingJobsFingerprint(remote.clothing) !==
      clothingJobsFingerprint(local?.clothing)
  ) {
    return remoteAt >= localAt;
  }
  return false;
}

/**
 * @param {object} snapshot
 */
export async function applyLabContinuitySnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return;
  applyingRemote = true;
  try {
    localSnapshot = mergeLabContinuitySnapshot(snapshot, emptyLabContinuitySnapshot());
    localSnapshot.updatedAt = snapshot.updatedAt || localSnapshot.updatedAt;
    localSnapshot.clientId = snapshot.clientId || localSnapshot.clientId;

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(LAB_CONTINUITY_EVENT, { detail: { snapshot: localSnapshot } }),
      );
    }

    if (adapters?.applyClothing && snapshot.clothing) {
      await adapters.applyClothing(snapshot.clothing, snapshot);
    }
    if (adapters?.applyStudioProgress && snapshot.studioProgress) {
      await adapters.applyStudioProgress(snapshot.studioProgress, snapshot);
    }
    if (adapters?.applyViewport && snapshot.viewport) {
      // Adapter may no-op (main viewport is explicit Load Model only).
      await adapters.applyViewport(snapshot.viewport, snapshot);
    }
    if (adapters?.applyCompanion && snapshot.companion) {
      await adapters.applyCompanion(snapshot.companion, snapshot);
    }
    if (adapters?.applyXrLab && snapshot.xrLab) {
      await adapters.applyXrLab(snapshot.xrLab, snapshot);
    }
  } finally {
    applyingRemote = false;
  }
}

async function pullAndMaybeApply() {
  const remote = await pullLabContinuity();
  publishEnabled = true;
  if (!shouldApplyRemoteSnapshot(remote)) return;
  console.info('[lab-continuity] applying remote snapshot', {
    updatedAt: remote?.updatedAt,
    route: remote?.route,
    viewportJob: remote?.viewport?.jobId || null,
    clothingFp: clothingJobsFingerprint(remote?.clothing).slice(0, 100),
    progress: remote?.studioProgress?.statusLine || null,
  });
  await applyLabContinuitySnapshot(remote);
}

/**
 * Start background pull loop (idempotent).
 */
export function startLabContinuitySync() {
  if (typeof window === 'undefined') return () => {};
  void pullAndMaybeApply();
  if (pullTimer) clearInterval(pullTimer);
  pullTimer = setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    void pullAndMaybeApply();
  }, PULL_INTERVAL_MS);

  const onVis = () => {
    if (document.visibilityState === 'visible') void pullAndMaybeApply();
  };
  document.addEventListener('visibilitychange', onVis);

  return () => {
    if (pullTimer) clearInterval(pullTimer);
    pullTimer = null;
    document.removeEventListener('visibilitychange', onVis);
  };
}

/** Test helpers */
export function _resetLabContinuityForTests() {
  cachedClientId = null;
  localSnapshot = null;
  applyingRemote = false;
  publishEnabled = false;
  lastSelfPublishAt = 0;
  adapters = null;
  if (publishTimer) clearTimeout(publishTimer);
  publishTimer = null;
  if (pullTimer) clearInterval(pullTimer);
  pullTimer = null;
}

export function _getLocalLabContinuitySnapshot() {
  return localSnapshot;
}

/** @param {boolean} enabled */
export function _setLabContinuityPublishEnabledForTests(enabled) {
  publishEnabled = Boolean(enabled);
}
