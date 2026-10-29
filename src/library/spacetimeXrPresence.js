/**
 * Space-Time XR presence client — joins Services.Presence, publishes local
 * walker pose, spawns remote scared-ghost capsule peers in the fabric scene.
 *
 * Local blob:/file: VRMs are uploaded once (WS binary preferred; HTTP PUT
 * fallback) so peers can fetch a shareable URL. A remote with an avatar URL
 * wears that VRM; the scared-ghost capsule stands in until the bytes load.
 * Viewpoint ghosts only appear when separated.
 */
import * as THREE from 'three';
import {
  isLocalOnlyAvatarUrl,
  makePresenceMessage,
  parsePresenceMessage,
  presenceRoomKey,
  readPresenceService,
  resolveAvatarUploadUrl,
  resolvePeerAvatarFetchUrl,
  resolvePresenceConnectUrl,
  presencePoseForPeer,
  presenceAnimForPeer,
  picoDisplayYaw,
  PICO_HOST_PRESENCE_ID,
  sanitizePresenceWear,
} from './spacetimePresenceProtocol.js';
import { AVATAR_WALLET_EVENT, AVATAR_WALLET_KEY, readActiveWalletAvatar } from './avatarWallet.js';
import {
  attachSpacetimeWearVrm,
  disposeSpacetimeWalkerVrm,
  loadSpacetimeWalkerVrm,
  seatSpacetimeWalkerSoles,
} from './spacetimeXrWalker.js';
import { XrAvatarLocomotionAnims } from './xrAvatarLocomotionAnims.js';
import {
  attachScaredGhostCapsule,
  createViewpointGhostCapsule,
  disposeViewpointGhostCapsule,
  isViewpointSeparated,
} from './spacetimePresenceViewpoint.js';

const POSE_INTERVAL_MS = 50;
const STABLE_CLIENT_KEY = 'spacetime-presence-client-id';
const HEADSET_KEY = 'spacetime-presence-headset-id';
const UPLOAD_FAIL_BACKOFF_MS = 8000;
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Prefer native XHR — core3dService patches window.fetch; Galaxy XR RemoteLog
 * shows blob GET + large PUT failing as TypeError: Failed to fetch at
 * core3dService.js (even when "rawFetch" was bound after the patch).
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string,string>, body?: ArrayBuffer|Blob|null }} [opts]
 * @returns {Promise<ArrayBuffer>}
 */
function xhrArrayBuffer(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(String(opts.method || 'GET'), url, true);
    xhr.responseType = 'arraybuffer';
    const headers = opts.headers || {};
    for (const [k, v] of Object.entries(headers)) {
      if (v != null) xhr.setRequestHeader(k, String(v));
    }
    xhr.onload = () => {
      const ok = xhr.status >= 200 && xhr.status < 300 || xhr.status === 0;
      if (!ok) {
        reject(new Error(`xhr ${xhr.status || 'error'}`));
        return;
      }
      resolve(xhr.response);
    };
    xhr.onerror = () => reject(new Error('xhr network'));
    xhr.ontimeout = () => reject(new Error('xhr timeout'));
    xhr.timeout = 120000;
    xhr.send(opts.body ?? null);
  });
}

/**
 * Prefer native fetch — core3dService patches window.fetch and large PUTs
 * through Vite often fail on Surface (RemoteLog: Failed to fetch).
 * Captured at call time via XHR instead; keep bind for non-avatar callers.
 */
const rawFetch =
  typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
    ? globalThis.fetch.bind(globalThis)
    : typeof fetch === 'function'
      ? fetch.bind(globalThis)
      : null;

function storageStores() {
  const stores = [];
  if (typeof localStorage !== 'undefined') stores.push(localStorage);
  if (typeof sessionStorage !== 'undefined') stores.push(sessionStorage);
  return stores;
}

function readStoredId(key) {
  for (const store of storageStores()) {
    try {
      const id = store.getItem(key);
      if (id && ID_RE.test(id)) return id;
    } catch {
      /* private mode */
    }
  }
  return '';
}

function writeStoredId(key, id) {
  if (!id || !ID_RE.test(id)) return;
  for (const store of storageStores()) {
    try {
      store.setItem(key, id);
    } catch {
      /* ignore */
    }
  }
}

function readStableClientId() {
  return readStoredId(STABLE_CLIENT_KEY);
}

function writeStableClientId(id) {
  writeStoredId(STABLE_CLIENT_KEY, id);
}

/** Same headset across tab restarts. sessionStorage alone minted a new visitor each visit. */
function readHeadsetId() {
  const existing = readStoredId(HEADSET_KEY);
  if (existing) return existing;
  const created =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `headset-${Date.now().toString(36)}`;
  writeStoredId(HEADSET_KEY, created);
  return created;
}

/**
 * @param {THREE.Object3D} parent
 * @param {string} id
 * @param {string} displayName
 */
function createCapsulePeer(parent, id, displayName) {
  const root = new THREE.Group();
  root.name = `PresencePeer:${id}`;
  attachScaredGhostCapsule(root, id);
  parent.add(root);
  return {
    id,
    root,
    kind: 'capsule',
    displayName,
    vrm: null,
    avatarUrl: '',
    avatarLoading: false,
    avatarFailed: false,
    /** @type {THREE.Group|null} */
    viewRoot: null,
  };
}

/**
 * Rebuild capsule placeholder after a failed VRM load left the root empty.
 * @param {ReturnType<typeof createCapsulePeer>} remote
 */
function restoreCapsuleMeshes(remote) {
  remote.loco?.dispose();
  remote.loco = null;
  disposeSpacetimeWalkerVrm(remote.root);
  attachScaredGhostCapsule(remote.root, remote.id);
  remote.kind = 'capsule';
  remote.vrm = null;
}

/**
 * @param {{
 *   parent: THREE.Object3D,
 *   fabricUrl: string,
 *   fabricDoc?: unknown,
 *   getLocalPose: () => ({
 *     p: number[],
 *     yaw: number,
 *     avatarUrl?: string,
 *     viewP?: number[],
 *     viewYaw?: number,
 *   }) | null,
 *   displayName?: string,
 *   presenceUrl?: string,
 * }} opts
 */
export function createSpacetimeXrPresence(opts) {
  const {
    parent,
    fabricUrl,
    fabricDoc = null,
    getLocalPose,
    getWearHost = null,
    displayName = 'Visitor',
    presenceUrl = '',
  } = opts;

  const service = readPresenceService(fabricDoc);
  const connectUrl = resolvePresenceConnectUrl(service, fabricUrl, presenceUrl);
  const container =
    fabricDoc && typeof fabricDoc === 'object' && typeof fabricDoc.Container === 'string'
      ? fabricDoc.Container
      : '';
  const room = presenceRoomKey(fabricUrl, {
    room: typeof service?.sRoom === 'string' ? service.sRoom : '',
    container,
  });

  /** @type {WebSocket|null} */
  let ws = null;
  /** @type {string|null} */
  let clientId = null;
  /** @type {string} */
  let avatarUploadPath = '';
  /** Shareable URL announced to peers (never blob:/file:). */
  let sharedAvatarUrl = '';
  /** Last local source URL we attempted to share (blob or https). */
  let lastLocalAvatarSource = '';
  /** @type {ArrayBuffer|null} */
  let cachedLocalAvatarBytes = null;
  let cachedLocalAvatarSource = '';
  let avatarUploadInFlight = false;
  let avatarUploadFailUntil = 0;
  /** @type {((msg: object) => void)|null} */
  let avatarStoredWaiter = null;

  /** @type {Map<string, ReturnType<typeof createCapsulePeer>>} */
  const remotes = new Map();
  let lastPoseSent = 0;
  let lastTickAt = 0;
  let closed = false;
  let reconnectTimer = null;
  let poseTimer = null;
  let reconnectAttempt = 0;

  const peersRoot = new THREE.Group();
  peersRoot.name = 'SpacetimePresencePeers';
  parent.add(peersRoot);

  function removeRemote(id) {
    const remote = remotes.get(id);
    if (!remote) return;
    remote.loco?.dispose();
    remote.loco = null;
    if (remote.kind === 'vrm') {
      disposeSpacetimeWalkerVrm(remote.root);
    }
    if (remote.viewRoot) {
      disposeViewpointGhostCapsule(remote.viewRoot);
      remote.viewRoot = null;
    }
    peersRoot.remove(remote.root);
    remotes.delete(id);
  }

  function peerPlanarSpeed(remote, p) {
    const now = performance.now();
    const prev = remote._planar;
    remote._planar = { x: p[0], z: p[2], t: now };
    if (!prev) return 0;
    const dt = (now - prev.t) / 1000;
    if (!(dt > 0) || dt > 0.5) return 0;
    return Math.hypot(p[0] - prev.x, p[2] - prev.z) / dt;
  }

  function logPicoCompare(pose, shownYaw, shownAnim, headP) {
    const now = performance.now();
    const yaw = Number(pose.yaw);
    const shown = Number(shownYaw);
    const key = [
      pose.p[0].toFixed(2),
      pose.p[2].toFixed(2),
      yaw.toFixed(3),
      pose.anim || 'none',
      shownAnim,
      shown.toFixed(3),
    ].join('|');
    if (key === logPicoCompare.key) return;
    if (now - (logPicoCompare.at || 0) < 250) return;
    logPicoCompare.at = now;
    logPicoCompare.key = key;
    const head = Array.isArray(headP) && headP.length >= 3
      ? `${headP[0].toFixed(2)},${headP[1].toFixed(2)},${headP[2].toFixed(2)}`
      : 'none';
    console.info(
      `[spacetime-xr] pico compare raw=${pose.p[0].toFixed(2)},${pose.p[1].toFixed(2)},${pose.p[2].toFixed(2)} yaw=${yaw.toFixed(3)} anim=${pose.anim || 'none'} shownYaw=${shown.toFixed(3)} shownAnim=${shownAnim} head=${head}`,
    );
  }

  function applyPose(remote, pose) {
    if (!pose?.p || pose.p.length < 3) return;
    const shown = presencePoseForPeer(remote.id, pose.p, pose.yaw);
    const p = shown.p || pose.p;
    remote.root.position.set(p[0], p[1], p[2]);
    let headP = null;
    if (remote.id === PICO_HOST_PRESENCE_ID && typeof pose.yaw === 'number') {
      headP = getLocalPose?.()?.viewP;
      const step = picoDisplayYaw({
        yaw: pose.yaw,
        x: p[0],
        z: p[2],
        headX: headP?.[0],
        headZ: headP?.[2],
        prevBase: remote._picoBase,
        prevShown: remote._picoShown,
      });
      remote._picoBase = step.base;
      remote._picoShown = step.shown;
      if (typeof step.shown === 'number') remote.root.rotation.set(0, step.shown, 0);
    } else if (typeof shown.yaw === 'number') {
      remote.root.rotation.set(0, shown.yaw, 0);
    } else if (Array.isArray(pose.q) && pose.q.length >= 4) {
      remote.root.quaternion.set(pose.q[0], pose.q[1], pose.q[2], pose.q[3]);
    }
    const shownAnim = presenceAnimForPeer(remote.id, pose.anim, peerPlanarSpeed(remote, p));
    applyRemoteAnim(remote, shownAnim);
    if (remote.id === PICO_HOST_PRESENCE_ID) {
      logPicoCompare(pose, remote._picoShown ?? shown.yaw, shownAnim, headP);
    }
  }

  function applyRemoteAnim(remote, anim) {
    if (anim !== 'idle' && anim !== 'walk' && anim !== 'run' && anim !== 'wave') return;
    remote.pendingAnim = anim;
    remote.loco?.playNamed(anim);
  }

  function bindRemoteLoco(remote) {
    remote.loco?.dispose();
    const loco = new XrAvatarLocomotionAnims();
    if (!loco.bindVrm(remote.vrm)) {
      remote.loco = null;
      return;
    }
    remote.loco = loco;
    loco.playNamed(remote.pendingAnim || 'idle');
  }

  /**
   * Dual presence: planted body + viewpoint capsule only when separated (≥0.85 m).
   * @param {ReturnType<typeof createCapsulePeer>} remote
   * @param {{ p?: number[], viewP?: number[], viewYaw?: number }|null|undefined} pose
   */
  function applyViewpointPose(remote, pose) {
    const viewP = pose?.viewP;
    const bodyP = pose?.p?.length >= 3
      ? pose.p
      : [remote.root.position.x, remote.root.position.y, remote.root.position.z];
    if (
      !Array.isArray(viewP) ||
      viewP.length < 3 ||
      viewP.some((n) => !Number.isFinite(n)) ||
      !isViewpointSeparated(bodyP, viewP)
    ) {
      if (remote.viewRoot) {
        disposeViewpointGhostCapsule(remote.viewRoot);
        remote.viewRoot = null;
      }
      return;
    }
    if (!remote.viewRoot) {
      remote.viewRoot = createViewpointGhostCapsule(peersRoot, remote.id);
    }
    remote.viewRoot.position.set(viewP[0], viewP[1], viewP[2]);
    if (typeof pose.viewYaw === 'number' && Number.isFinite(pose.viewYaw)) {
      remote.viewRoot.rotation.set(0, pose.viewYaw, 0);
    }
  }

  /**
   * @param {ArrayBuffer} buf
   * @returns {Promise<object>}
   */
  function uploadAvatarViaWs(buf) {
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        reject(new Error('presence ws not open'));
        return;
      }
      const bytes = buf?.byteLength || 0;
      if (bytes <= 0) {
        reject(new Error('invalid avatar-bin size'));
        return;
      }
      const timeout = setTimeout(() => {
        if (avatarStoredWaiter) avatarStoredWaiter = null;
        reject(new Error('avatar-stored timeout'));
      }, 90000);
      avatarStoredWaiter = (msg) => {
        clearTimeout(timeout);
        avatarStoredWaiter = null;
        if (msg?.type === 'avatar-stored') resolve(msg);
        else reject(new Error(msg?.message || 'avatar upload rejected'));
      };
      ws.send(
        JSON.stringify(
          makePresenceMessage('avatar-bin', {
            bytes,
            mime: 'model/gltf-binary',
          }),
        ),
      );
      // Blob is more reliable than raw ArrayBuffer on Pico / some XR browsers.
      ws.send(new Blob([buf], { type: 'model/gltf-binary' }));
    });
  }

  /**
   * @param {string} uploadUrl
   * @param {ArrayBuffer} buf
   */
  async function uploadAvatarViaHttp(uploadUrl, buf) {
    await xhrArrayBuffer(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'model/gltf-binary' },
      body: buf,
    });
  }

  /**
   * Upload local blob VRM once; set sharedAvatarUrl for pose announcements.
   * @param {string} localUrl
   */
  async function shareLocalAvatar(localUrl) {
    const src = String(localUrl || '').trim();
    const uploadClientId = clientId;
    const uploadPath = avatarUploadPath;
    if (!src || !uploadClientId || closed) return;
    if (src === lastLocalAvatarSource && sharedAvatarUrl) return;
    if (avatarUploadInFlight) return;
    if (performance.now() < avatarUploadFailUntil) return;

    if (!isLocalOnlyAvatarUrl(src)) {
      lastLocalAvatarSource = src;
      sharedAvatarUrl = src;
      console.info('[spacetime-xr] presence avatar shareable', { url: sharedAvatarUrl });
      return;
    }

    avatarUploadInFlight = true;
    lastLocalAvatarSource = src;
    try {
      let buf = cachedLocalAvatarBytes;
      if (!buf || cachedLocalAvatarSource !== src) {
        try {
          buf = await xhrArrayBuffer(src);
          if (!buf || buf.byteLength <= 0) throw new Error('empty avatar bytes');
          cachedLocalAvatarBytes = buf;
          cachedLocalAvatarSource = src;
        } catch (fetchErr) {
          if (cachedLocalAvatarBytes) {
            buf = cachedLocalAvatarBytes;
            console.warn(
              '[spacetime-xr] presence local avatar fetch failed; using cached bytes',
              fetchErr?.message || fetchErr,
            );
          } else {
            throw fetchErr;
          }
        }
      }
      if (closed || clientId !== uploadClientId) {
        console.info('[spacetime-xr] presence avatar upload aborted (session changed)', {
          uploadClientId,
          clientId,
        });
        return;
      }

      // Prefer HTTP XHR (RemoteLog: Galaxy .224 Failed to fetch via patched fetch;
      // Pico/Galaxy often get WS "invalid avatar-bin size" through the Vite proxy).
      let via = 'http';
      const uploadUrl = resolveAvatarUploadUrl(connectUrl, uploadClientId, uploadPath);
      try {
        if (!uploadUrl) throw new Error('no avatar upload url');
        await uploadAvatarViaHttp(uploadUrl, buf);
      } catch (httpErr) {
        console.warn(
          '[spacetime-xr] presence avatar HTTP upload failed; trying WS',
          httpErr?.message || httpErr,
        );
        via = 'ws';
        await uploadAvatarViaWs(buf);
      }

      if (closed || clientId !== uploadClientId) return;
      sharedAvatarUrl =
        resolvePeerAvatarFetchUrl(`/presence/avatar/${uploadClientId}`, connectUrl) ||
        resolveAvatarUploadUrl(connectUrl, uploadClientId, uploadPath) ||
        '';
      avatarUploadFailUntil = 0;
      console.info('[spacetime-xr] presence avatar uploaded', {
        bytes: buf.byteLength,
        clientId: uploadClientId,
        sharedAvatarUrl,
        via,
      });
    } catch (err) {
      console.warn('[spacetime-xr] presence avatar upload failed', err);
      avatarUploadFailUntil = performance.now() + UPLOAD_FAIL_BACKOFF_MS;
      if (clientId === uploadClientId) {
        lastLocalAvatarSource = '';
        sharedAvatarUrl = '';
      }
    } finally {
      avatarUploadInFlight = false;
      if (!closed && clientId && clientId !== uploadClientId) {
        const local = getLocalPose?.();
        if (local?.avatarUrl) void shareLocalAvatar(local.avatarUrl);
      }
    }
  }

  async function ensureRemote(peer) {
    if (!peer?.id || peer.id === clientId) return;
    let remote = remotes.get(peer.id);
    if (!remote) {
      remote = createCapsulePeer(peersRoot, peer.id, peer.displayName || 'Peer');
      remotes.set(peer.id, remote);
      console.info('[spacetime-xr] presence peer join', {
        id: peer.id,
        name: peer.displayName,
        peers: remotes.size,
      });
    }
    if (peer.worn && typeof peer.worn === 'object') {
      remote.worn = { ...(remote.worn || {}), ...peer.worn };
    }
    if (peer.pose) {
      applyPose(remote, peer.pose);
      applyViewpointPose(remote, peer.pose);
    }

    const fetchUrl = resolvePeerAvatarFetchUrl(String(peer.avatarUrl || ''), connectUrl);
    const retry = peer.forceAvatarRetry === true;
    if (
      remote.avatarFailed &&
      remote.avatarRetryAt &&
      performance.now() >= remote.avatarRetryAt &&
      (remote.avatarAttempts || 0) < 4
    ) {
      remote.avatarFailed = false;
    }
    if (fetchUrl && (retry || remote.avatarUrl !== fetchUrl || remote.kind !== 'vrm')) {
      if (retry) {
        remote.avatarFailed = false;
        remote.avatarLoading = false;
      }
      const cooling =
        !retry && remote.avatarRetryAt && performance.now() < remote.avatarRetryAt;
      if (
        !remote.avatarFailed &&
        !cooling &&
        (!remote.avatarLoading || remote.avatarUrl !== fetchUrl)
      ) {
        void loadRemoteAvatar(remote, fetchUrl);
      }
      return;
    }
    if (!fetchUrl && remote.kind !== 'vrm' && !remote.loggedNoAvatar) {
      remote.loggedNoAvatar = true;
      console.info('[spacetime-xr] presence peer capsule (no avatar url)', { id: peer.id });
    }

    if (remote.kind !== 'vrm' && !remote.root.getObjectByName('ScaredGhostFace')) {
      restoreCapsuleMeshes(remote);
    }
    if (remote.vrm) void applyRemoteWorn(remote);
  }

  async function applyRemoteWorn(remote) {
    const scene = remote?.vrm?.scene;
    if (!scene || !remote.worn) return;
    if (!remote.wornShown) remote.wornShown = {};
    for (const entry of Object.values(remote.worn)) {
      if (!entry?.slot) continue;
      const next = entry.assetUrl || '';
      if (remote.wornShown[entry.slot] === next) continue;
      try {
        await attachSpacetimeWearVrm(scene, next, entry.slot);
        remote.wornShown[entry.slot] = next;
      } catch (err) {
        console.warn('[spacetime-xr] presence wear failed', remote.id, entry.slot, err?.message || err);
      }
    }
  }

  function shareWalletAvatar() {
    const active = readActiveWalletAvatar();
    const url = String(active?.avatarUrl || '');
    if (!url || isLocalOnlyAvatarUrl(url)) return;
    void shareLocalAvatar(url);
  }

  function onWalletAvatar(ev) {
    if (ev?.detail && ev.detail.roomAvatar !== true) return;
    shareWalletAvatar();
  }

  function onWalletStorage(ev) {
    if (ev.key !== AVATAR_WALLET_KEY) return;
    shareWalletAvatar();
  }

  /**
   * Replace the capsule with the peer's VRM. The root pose stays on the group.
   * @param {ReturnType<typeof createCapsulePeer>} remote
   * @param {string} fetchUrl
   */
  async function loadRemoteAvatar(remote, fetchUrl) {
    const gen = (remote.avatarGen || 0) + 1;
    remote.avatarGen = gen;
    remote.avatarLoading = true;
    remote.avatarUrl = fetchUrl;
    remote.avatarAttempts = (remote.avatarAttempts || 0) + 1;
    let blobUrl = '';
    console.info('[spacetime-xr] presence peer VRM start', {
      id: remote.id,
      bytesUrl: fetchUrl,
    });
    try {
      const buf = await xhrArrayBuffer(fetchUrl);
      if (!buf || buf.byteLength < 32) throw new Error('empty avatar');
      blobUrl = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
      const loaded = await loadSpacetimeWalkerVrm(remote.root, blobUrl);
      if (closed || remotes.get(remote.id) !== remote) return;
      if (remote.avatarGen !== gen) {
        const current = remote.avatarUrl;
        if (current && current !== fetchUrl) void loadRemoteAvatar(remote, current);
        return;
      }
      remote.vrm = loaded?.vrm || null;
      remote.kind = remote.vrm ? 'vrm' : 'capsule';
      if (remote.vrm) {
        remote.avatarFailed = false;
        remote.avatarAttempts = 0;
        seatSpacetimeWalkerSoles(remote.vrm);
        bindRemoteLoco(remote);
        void applyRemoteWorn(remote);
      } else {
        restoreCapsuleMeshes(remote);
      }
      console.info('[spacetime-xr] presence peer VRM', {
        id: remote.id,
        kind: remote.kind,
      });
    } catch (err) {
      console.warn('[spacetime-xr] presence peer VRM failed', remote.id, err?.message || err);
      if (remotes.get(remote.id) === remote && remote.avatarGen === gen) {
        remote.avatarFailed = (remote.avatarAttempts || 0) >= 4;
        remote.avatarRetryAt = performance.now() + 4000;
        restoreCapsuleMeshes(remote);
      }
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      if (remotes.get(remote.id) === remote && remote.avatarGen === gen) {
        remote.avatarLoading = false;
      }
    }
  }

  function handleMessage(raw) {
    const msg = parsePresenceMessage(raw);
    if (!msg) return;

    if (msg.type === 'avatar-stored' || (msg.type === 'error' && avatarStoredWaiter)) {
      if (avatarStoredWaiter) avatarStoredWaiter(msg);
      if (msg.type === 'avatar-stored') return;
    }

    if (msg.type === 'welcome') {
      clientId = typeof msg.clientId === 'string' ? msg.clientId : null;
      if (clientId) writeStableClientId(clientId);
      avatarUploadPath =
        typeof msg.avatarUploadPath === 'string' ? msg.avatarUploadPath : '';
      const peers = Array.isArray(msg.peers) ? msg.peers : [];
      peers.forEach((p) => {
        const existing = p?.id ? remotes.get(p.id) : null;
        void ensureRemote({
          ...p,
          forceAvatarRetry: !existing || existing.kind !== 'vrm',
        });
      });

      if (msg.avatarReady && clientId) {
        sharedAvatarUrl =
          resolvePeerAvatarFetchUrl(`/presence/avatar/${clientId}`, connectUrl) || '';
        const local = getLocalPose?.();
        const src = local?.avatarUrl || '';
        if (src && cachedLocalAvatarSource === src && cachedLocalAvatarBytes) {
          lastLocalAvatarSource = src;
        } else if (src && !isLocalOnlyAvatarUrl(src)) {
          lastLocalAvatarSource = src;
          sharedAvatarUrl = src;
        } else if (src) {
          lastLocalAvatarSource = '';
          void shareLocalAvatar(src);
        }
      } else {
        const local = getLocalPose?.();
        if (local?.avatarUrl) void shareLocalAvatar(local.avatarUrl);
      }

      console.info('[spacetime-xr] presence welcome', {
        clientId,
        room: msg.room,
        peers: peers.length,
        connectUrl,
        avatarUploadPath,
        avatarReady: !!msg.avatarReady,
      });
      const local = getLocalPose?.();
      if (!local?.avatarUrl) shareWalletAvatar();
      return;
    }
    if (msg.type === 'join' && msg.peer) {
      void ensureRemote(msg.peer);
      return;
    }
    if (msg.type === 'leave' && typeof msg.clientId === 'string') {
      removeRemote(msg.clientId);
      console.info('[spacetime-xr] presence peer leave', { id: msg.clientId });
      return;
    }
    if (msg.type === 'avatar' && typeof msg.clientId === 'string') {
      if (msg.clientId === clientId) {
        sharedAvatarUrl =
          resolvePeerAvatarFetchUrl(String(msg.avatarUrl || ''), connectUrl) ||
          sharedAvatarUrl;
        return;
      }
      const existing = remotes.get(msg.clientId);
      if (existing) existing.avatarFailed = false;
      void ensureRemote({
        id: msg.clientId,
        avatarUrl: msg.avatarUrl,
        forceAvatarRetry: true,
      });
      return;
    }
    if (msg.type === 'pose' && typeof msg.clientId === 'string') {
      const pose = {
        p: msg.p,
        q: msg.q,
        yaw: msg.yaw,
        t: msg.t,
        anim: msg.anim,
        viewP: msg.viewP,
        viewYaw: msg.viewYaw,
      };
      void ensureRemote({
        id: msg.clientId,
        avatarUrl: msg.avatarUrl,
        pose,
      });
      const remote = remotes.get(msg.clientId);
      if (remote) {
        applyPose(remote, pose);
        applyViewpointPose(remote, pose);
      }
      return;
    }
    if (msg.type === 'wear' && typeof msg.clientId === 'string' && msg.clientId !== clientId) {
      const wear = sanitizePresenceWear(msg);
      if (!wear) return;
      void ensureRemote({ id: msg.clientId });
      const remote = remotes.get(msg.clientId);
      if (!remote) return;
      if (!remote.worn) remote.worn = {};
      const prev = remote.worn[wear.slot];
      if (prev && prev.seq > wear.seq) return;
      if (wear.assetUrl || wear.label) remote.worn[wear.slot] = wear;
      else delete remote.worn[wear.slot];
      void applyRemoteWorn(remote);
    }
  }

  function sendPose() {
    if (!ws || ws.readyState !== WebSocket.OPEN || !clientId) return;
    const now = performance.now();
    if (now - lastPoseSent < POSE_INTERVAL_MS) return;
    const local = getLocalPose?.();
    if (!local?.p) return;
    lastPoseSent = now;

    const localAvatar = typeof local.avatarUrl === 'string' ? local.avatarUrl : '';
    if (localAvatar && localAvatar !== lastLocalAvatarSource) {
      void shareLocalAvatar(localAvatar);
    }

    const viewSeparated =
      Array.isArray(local.viewP) &&
      local.viewP.length >= 3 &&
      isViewpointSeparated(local.p, local.viewP);

    ws.send(
      JSON.stringify(
        makePresenceMessage('pose', {
          t: Date.now(),
          p: local.p,
          yaw: local.yaw,
          anim:
            local.anim === 'walk' || local.anim === 'run' || local.anim === 'wave'
              ? local.anim
              : 'idle',
          avatarUrl: sharedAvatarUrl || undefined,
          ...(viewSeparated
            ? {
                viewP: local.viewP,
                viewYaw: typeof local.viewYaw === 'number' ? local.viewYaw : undefined,
              }
            : {}),
        }),
      ),
    );
  }

  function connect() {
    if (closed || !connectUrl) {
      if (!connectUrl) {
        console.warn('[spacetime-xr] presence skipped — no connect URL');
      }
      return;
    }
    try {
      ws = new WebSocket(connectUrl);
    } catch (err) {
      console.warn('[spacetime-xr] presence WebSocket construct failed', err);
      scheduleReconnect();
      return;
    }
    ws.binaryType = 'arraybuffer';
    ws.addEventListener('open', () => {
      reconnectAttempt = 0;
      sharedAvatarUrl = '';
      lastLocalAvatarSource = '';
      const stableId = readStableClientId();
      const headsetId = readHeadsetId();
      ws.send(
        JSON.stringify(
          makePresenceMessage('hello', {
            fabricKey: room,
            displayName,
            avatarUrl: '',
            headsetId,
            ...(stableId ? { clientId: stableId } : {}),
          }),
        ),
      );
      console.info('[spacetime-xr] presence connected', {
        connectUrl,
        room,
        stableId: stableId || null,
        headsetId,
      });
    });
    ws.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string') return;
      handleMessage(String(ev.data));
    });
    ws.addEventListener('close', (ev) => {
      console.info('[spacetime-xr] presence closed', {
        code: ev.code,
        reason: ev.reason || '',
        connectUrl,
      });
      scheduleReconnect();
    });
    ws.addEventListener('error', () => {
      console.warn('[spacetime-xr] presence WebSocket error', { connectUrl });
    });
  }

  function scheduleReconnect() {
    if (closed || reconnectTimer) return;
    reconnectAttempt += 1;
    const delay = Math.min(15000, 1500 * reconnectAttempt);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  if (typeof window !== 'undefined') {
    window.addEventListener(AVATAR_WALLET_EVENT, onWalletAvatar);
    window.addEventListener('storage', onWalletStorage);
  }

  console.info('[spacetime-xr] presence starting', { connectUrl, room, hasService: !!service });
  connect();
  poseTimer = setInterval(sendPose, POSE_INTERVAL_MS);

  return {
    get connectUrl() {
      return connectUrl;
    },
    get clientId() {
      return clientId;
    },
    get sharedAvatarUrl() {
      return sharedAvatarUrl;
    },
    /**
     * Call when the local walker VRM URL changes (file pick / reload).
     * @param {string} vrmUrl
     */
    setLocalAvatarUrl(vrmUrl) {
      void shareLocalAvatar(vrmUrl);
    },
    tick() {
      sendPose();
      const now = performance.now();
      const dt = lastTickAt > 0 ? Math.min(0.1, (now - lastTickAt) / 1000) : POSE_INTERVAL_MS / 1000;
      lastTickAt = now;
      for (const remote of remotes.values()) {
        if (remote.vrm) {
          try {
            remote.vrm.update(dt);
            seatSpacetimeWalkerSoles(remote.vrm);
            remote.loco?.tickMixer(dt);
          } catch {
            /* ignore */
          }
        }
      }
    },
    dispose() {
      closed = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener(AVATAR_WALLET_EVENT, onWalletAvatar);
        window.removeEventListener('storage', onWalletStorage);
      }
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (poseTimer) clearInterval(poseTimer);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
      for (const id of [...remotes.keys()]) removeRemote(id);
      parent.remove(peersRoot);
    },
  };
}
