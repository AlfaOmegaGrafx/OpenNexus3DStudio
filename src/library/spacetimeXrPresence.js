/**
 * Space-Time XR presence client — joins Services.Presence, publishes local
 * walker pose, spawns remote capsule (or VRM) peers in the fabric scene.
 *
 * Local blob:/file: VRMs are uploaded once (WS binary preferred; HTTP PUT
 * fallback) so peers can fetch a shareable URL. Capsules stay until VRM
 * load succeeds. Viewpoint ghost capsules only appear when separated.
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
} from './spacetimePresenceProtocol.js';
import { loadSpacetimeWalkerVrm, disposeSpacetimeWalkerVrm } from './spacetimeXrWalker.js';
import {
  createViewpointGhostCapsule,
  disposeViewpointGhostCapsule,
  isViewpointSeparated,
} from './spacetimePresenceViewpoint.js';

const POSE_INTERVAL_MS = 50;
const STABLE_CLIENT_KEY = 'spacetime-presence-client-id';
const UPLOAD_FAIL_BACKOFF_MS = 8000;

/**
 * Prefer native fetch — core3dService patches window.fetch and large PUTs
 * through Vite often fail on Surface (RemoteLog: Failed to fetch).
 */
const rawFetch =
  typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
    ? globalThis.fetch.bind(globalThis)
    : typeof fetch === 'function'
      ? fetch.bind(globalThis)
      : null;

/**
 * @param {string} id
 */
function colorForId(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return new THREE.Color().setHSL(hue / 360, 0.65, 0.55);
}

function readStableClientId() {
  try {
    const id = sessionStorage.getItem(STABLE_CLIENT_KEY);
    if (id && /^[A-Za-z0-9_-]{8,64}$/.test(id)) return id;
  } catch {
    /* private mode */
  }
  return '';
}

function writeStableClientId(id) {
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) return;
  try {
    sessionStorage.setItem(STABLE_CLIENT_KEY, id);
  } catch {
    /* ignore */
  }
}

/**
 * @param {THREE.Object3D} parent
 * @param {string} id
 * @param {string} displayName
 */
function createCapsulePeer(parent, id, displayName) {
  const root = new THREE.Group();
  root.name = `PresencePeer:${id}`;
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.28, 1.1, 4, 8),
    new THREE.MeshStandardMaterial({
      color: colorForId(id),
      roughness: 0.55,
      metalness: 0.05,
      emissive: colorForId(id),
      emissiveIntensity: 0.35,
    }),
  );
  body.position.y = 0.95;
  body.castShadow = true;
  root.add(body);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 12),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: colorForId(id),
      emissiveIntensity: 0.6,
    }),
  );
  head.position.y = 1.65;
  root.add(head);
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
  disposeSpacetimeWalkerVrm(remote.root);
  const col = colorForId(remote.id);
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.28, 1.1, 4, 8),
    new THREE.MeshStandardMaterial({
      color: col,
      roughness: 0.55,
      metalness: 0.05,
      emissive: col,
      emissiveIntensity: 0.35,
    }),
  );
  body.position.y = 0.95;
  body.castShadow = true;
  remote.root.add(body);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 12),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: col,
      emissiveIntensity: 0.6,
    }),
  );
  head.position.y = 1.65;
  remote.root.add(head);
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

  function applyPose(remote, pose) {
    if (!pose?.p || pose.p.length < 3) return;
    remote.root.position.set(pose.p[0], pose.p[1], pose.p[2]);
    if (typeof pose.yaw === 'number') {
      remote.root.rotation.set(0, pose.yaw, 0);
    } else if (Array.isArray(pose.q) && pose.q.length >= 4) {
      remote.root.quaternion.set(pose.q[0], pose.q[1], pose.q[2], pose.q[3]);
    }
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
            bytes: buf.byteLength,
            mime: 'model/gltf-binary',
          }),
        ),
      );
      ws.send(buf);
    });
  }

  /**
   * @param {string} uploadUrl
   * @param {ArrayBuffer} buf
   */
  async function uploadAvatarViaHttp(uploadUrl, buf) {
    if (!rawFetch) throw new Error('fetch unavailable');
    const put = await rawFetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'model/gltf-binary' },
      body: buf,
    });
    if (!put.ok) throw new Error(`upload ${put.status}`);
    return put;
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
          const res = await (rawFetch || fetch)(src);
          if (!res.ok) throw new Error(`local fetch ${res.status}`);
          buf = await res.arrayBuffer();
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

      let via = 'ws';
      try {
        await uploadAvatarViaWs(buf);
      } catch (wsErr) {
        console.warn(
          '[spacetime-xr] presence avatar WS upload failed; trying HTTP',
          wsErr?.message || wsErr,
        );
        const uploadUrl = resolveAvatarUploadUrl(connectUrl, uploadClientId, uploadPath);
        if (!uploadUrl) throw wsErr;
        via = 'http';
        await uploadAvatarViaHttp(uploadUrl, buf);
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
    if (peer.pose) {
      applyPose(remote, peer.pose);
      applyViewpointPose(remote, peer.pose);
    }

    const rawAvatar = typeof peer.avatarUrl === 'string' ? peer.avatarUrl.trim() : '';
    const fetchUrl = resolvePeerAvatarFetchUrl(rawAvatar, connectUrl);
    if (!fetchUrl) return;
    if (remote.kind === 'vrm' && remote.avatarUrl === fetchUrl) return;
    if (remote.avatarLoading) return;
    const forceRetry = peer.forceAvatarRetry === true;
    if (remote.avatarFailed && remote.avatarUrl === fetchUrl && !forceRetry) return;

    remote.avatarUrl = fetchUrl;
    remote.avatarLoading = true;
    remote.avatarFailed = false;
    try {
      if (forceRetry) {
        await new Promise((r) => setTimeout(r, 250));
      }
      // Load into a temp group so a failed fetch never blanks the capsule.
      const holder = new THREE.Group();
      const loaded = await loadSpacetimeWalkerVrm(holder, fetchUrl);
      if (closed || !remotes.has(peer.id)) {
        disposeSpacetimeWalkerVrm(holder);
        return;
      }
      disposeSpacetimeWalkerVrm(remote.root);
      for (const child of [...holder.children]) {
        remote.root.add(child);
      }
      remote.root.visible = true;
      remote.kind = 'vrm';
      remote.vrm = loaded?.vrm || null;
      console.info('[spacetime-xr] presence remote avatar ready', {
        id: peer.id,
        url: fetchUrl,
      });
    } catch (err) {
      remote.avatarFailed = true;
      if (remote.kind !== 'capsule' || remote.root.children.length === 0) {
        restoreCapsuleMeshes(remote);
      }
      console.warn('[spacetime-xr] presence remote avatar failed', {
        id: peer.id,
        url: fetchUrl,
        err: err?.message || String(err),
      });
    } finally {
      remote.avatarLoading = false;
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
        void ensureRemote(p);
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
      ws.send(
        JSON.stringify(
          makePresenceMessage('hello', {
            fabricKey: room,
            displayName,
            avatarUrl: '',
            ...(stableId ? { clientId: stableId } : {}),
          }),
        ),
      );
      console.info('[spacetime-xr] presence connected', { connectUrl, room, stableId: stableId || null });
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
      for (const remote of remotes.values()) {
        if (remote.vrm) {
          try {
            remote.vrm.update(POSE_INTERVAL_MS / 1000);
          } catch {
            /* ignore */
          }
        }
      }
    },
    dispose() {
      closed = true;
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
