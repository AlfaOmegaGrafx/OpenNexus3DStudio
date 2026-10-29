/**
 * Space-Time Presence — OMB-aligned fabric service protocol (v1).
 *
 * MSF declares `Services.Presence` (name-keyed object). Hosts (/spacetime-xr,
 * later SpaceTimeHost) connect to `sConnect` and speak this JSON WebSocket API.
 * Poses are fabric metres, Y-up (WebXR / Three.js). Z-up hosts convert.
 *
 * @see https://omb.wiki/sneeze/systems/scene — Services are free-form per name
 */

export const SPACETIME_PRESENCE_PROTOCOL = 'spacetime-presence/v1';
/** SpaceTime Host presence id. Its yaw is CCW about Z-up; presence stores sneeze Y as −Z. */
export const PICO_HOST_PRESENCE_ID = 'pico-host-b3110';
export const SPACETIME_PRESENCE_VERSION = 1;
/** Surface LAN port — keep clear of companion :8464 and Cursor utilities :8465–8466. */
export const SPACETIME_PRESENCE_DEFAULT_PORT = 8470;
export const SPACETIME_PRESENCE_PATH = '/presence';
/** Vite same-origin path (Galaxy reaches :3000; avoids flaky :8470 proxy). */
export const SPACETIME_PRESENCE_VITE_PATH = '/__presence';

/** @typedef {'hello'|'welcome'|'join'|'leave'|'pose'|'avatar'|'wear'|'error'} PresenceMsgType */

/** Appearance slots a presence peer can wear. Same names as Choose Appearance. */
export const PRESENCE_WEAR_SLOTS = Object.freeze([
  'Body',
  'Head',
  'Hair',
  'Hands',
  'Shoes',
  'Chest',
  'Waist',
  'Neck',
  'Legs',
]);

/**
 * True when a URL is only meaningful in the local browser (peers cannot fetch).
 * @param {string} url
 */
export function isLocalOnlyAvatarUrl(url) {
  const u = String(url || '').trim();
  return !u || u.startsWith('blob:') || u.startsWith('file:');
}

/**
 * HTTP(S) origin+path base matching a presence WebSocket URL.
 * `wss://host:3000/__presence` → `https://host:3000/__presence`
 * `wss://host:8470/presence` → `https://host:8470/presence`
 * @param {string} wsUrl
 */
export function presenceHttpBaseFromWsUrl(wsUrl) {
  try {
    const u = new URL(wsUrl);
    u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
    return u.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

/**
 * Map server avatar path (`/presence/avatar/:id`) to a browser-fetchable URL
 * for the current connect (Vite `/__presence` or direct `:8470`).
 * @param {string} avatarUrlOrPath
 * @param {string} connectWsUrl
 */
export function resolvePeerAvatarFetchUrl(avatarUrlOrPath, connectWsUrl) {
  const raw = String(avatarUrlOrPath || '').trim();
  if (!raw || isLocalOnlyAvatarUrl(raw)) return '';
  if (/^https?:\/\//i.test(raw)) return raw;

  const base = presenceHttpBaseFromWsUrl(connectWsUrl);
  if (!base) return '';
  try {
    const origin = new URL(base).origin;
    let path = raw.startsWith('/') ? raw : `/${raw}`;
    // Server always stores under /presence/…; Vite clients need /__presence/…
    if (base.includes(SPACETIME_PRESENCE_VITE_PATH) && path.startsWith(SPACETIME_PRESENCE_PATH)) {
      path = SPACETIME_PRESENCE_VITE_PATH + path.slice(SPACETIME_PRESENCE_PATH.length);
    }
    return `${origin}${path}`;
  } catch {
    return '';
  }
}

/**
 * Absolute PUT URL for uploading this client's VRM bytes.
 * @param {string} connectWsUrl
 * @param {string} clientId
 * @param {string=} uploadPathFromWelcome  e.g. `/presence/avatar/<id>`
 */
export function resolveAvatarUploadUrl(connectWsUrl, clientId, uploadPathFromWelcome = '') {
  const path =
    (uploadPathFromWelcome && String(uploadPathFromWelcome).trim()) ||
    `${SPACETIME_PRESENCE_PATH}/avatar/${clientId}`;
  return resolvePeerAvatarFetchUrl(path, connectWsUrl);
}

/**
 * Stable room id from fabric URL or MSF Container / sRoom.
 * Prefer explicit MSF identity (sRoom / Container) so all hosts share one room.
 * @param {string} fabricUrl
 * @param {{ container?: string, room?: string }=} opts
 */
export function presenceRoomKey(fabricUrl, opts = {}) {
  const room = opts.room != null ? String(opts.room).trim() : '';
  if (room) return room.replace(/\s+/g, '_');
  const container = opts.container != null ? String(opts.container).trim() : '';
  if (container) return container.replace(/\s+/g, '_');
  try {
    const u = new URL(fabricUrl);
    const root = u.searchParams.get('root');
    if (root && /^\d+$/.test(root)) return `scene-${root}`;
    const base = u.pathname.replace(/\/+$/, '') || '/fabric/sneeze.msf';
    return root ? `${base}?root=${root}` : base;
  } catch {
    return String(fabricUrl || 'default').slice(0, 200);
  }
}

/**
 * Build browser-reachable WSS from fabric origin (Surface :8470 proxy).
 * @param {string} fabricUrl
 * @param {number=} port
 */
export function presenceWsUrlFromFabric(fabricUrl, port = SPACETIME_PRESENCE_DEFAULT_PORT) {
  try {
    const u = new URL(fabricUrl);
    const proto = u.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${u.hostname}:${port}${SPACETIME_PRESENCE_PATH}`;
  } catch {
    return '';
  }
}

/**
 * Prefer Vite `/__presence` when the page is the Surface OpenNexus HTTPS app.
 * Falls back to MSF `sConnect` / fabric-derived `:8470`.
 * @param {unknown} presenceService
 * @param {string} fabricUrl
 * @param {string=} overrideUrl
 */
export function resolvePresenceConnectUrl(presenceService, fabricUrl, overrideUrl = '') {
  const o = (overrideUrl || '').trim();
  if (o) return o;

  if (typeof window !== 'undefined' && window.location?.hostname) {
    const { protocol, hostname, port } = window.location;
    // OpenNexus Vite (:3000) — tunnel via Vite WS proxy (Galaxy already reaches :3000).
    if (port === '3000') {
      const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${hostname}:${port}${SPACETIME_PRESENCE_VITE_PATH}`;
    }
  }

  const svc = presenceService && typeof presenceService === 'object' ? presenceService : null;
  const declared = svc && typeof svc.sConnect === 'string' ? svc.sConnect.trim() : '';
  if (declared) {
    try {
      const fabric = new URL(fabricUrl);
      const connect = new URL(declared);
      if (fabric.hostname && connect.hostname !== fabric.hostname) {
        connect.hostname = fabric.hostname;
        if (!connect.port || connect.port === '443' || connect.port === '80') {
          connect.port = String(SPACETIME_PRESENCE_DEFAULT_PORT);
        }
        return connect.toString();
      }
    } catch {
      /* keep declared */
    }
    return declared;
  }
  return presenceWsUrlFromFabric(fabricUrl);
}

/**
 * Read Services.Presence from a fabric JSON document.
 * @param {unknown} doc
 */
export function readPresenceService(doc) {
  const services = doc && typeof doc === 'object' ? doc.Services : null;
  if (!services || typeof services !== 'object' || Array.isArray(services)) return null;
  const p = services.Presence;
  return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
}

/**
 * @param {PresenceMsgType} type
 * @param {Record<string, unknown>} fields
 */
export function makePresenceMessage(type, fields = {}) {
  return { v: SPACETIME_PRESENCE_VERSION, type, ...fields };
}

/**
 * @param {string} raw
 * @returns {Record<string, unknown>|null}
 */
export function parsePresenceMessage(raw) {
  try {
    const msg = JSON.parse(raw);
    if (!msg || typeof msg !== 'object' || msg.v !== SPACETIME_PRESENCE_VERSION) return null;
    if (typeof msg.type !== 'string') return null;
    return msg;
  } catch {
    return null;
  }
}

/** Below this, a Pico body that announced idle is standing. Above it, the feet are walking. */
export const PICO_WALK_SPEED_MPS = 0.35;
/** Pico walk is 2.4 m/s. Left trigger is 4.8. This sits between them. */
export const PICO_RUN_SPEED_MPS = 3.6;

/**
 * Display pose for a presence peer.
 * Pico’s feet already move the right way. The chest faces the other way, so
 * Space-Time XR adds half a turn. Position stays on the presence coordinates.
 * @param {string} id
 * @param {number[]|undefined} p
 * @param {number|undefined} yaw
 */
export function presencePoseForPeer(id, p, yaw) {
  if (id !== PICO_HOST_PRESENCE_ID) return { p, yaw };
  return {
    p,
    yaw: typeof yaw === 'number' && Number.isFinite(yaw) ? yaw + Math.PI : yaw,
  };
}

function wrapPi(delta) {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Third-person turn for the Pico avatar, using the Space-Time XR headset.
 * The 180° facing stays. While that chest points at the headset, the next
 * turn goes the other way, same rule as OpenNexus third person
 * (`resolveOpenNexusAvatarTurnYawDelta`).
 * @param {{
 *   yaw: number,
 *   x: number,
 *   z: number,
 *   headX?: number,
 *   headZ?: number,
 *   prevBase?: number,
 *   prevShown?: number,
 * }} sample
 */
export function picoDisplayYaw(sample) {
  const yaw = sample?.yaw;
  if (typeof yaw !== 'number' || !Number.isFinite(yaw)) {
    return { base: yaw, shown: yaw };
  }
  const base = yaw + Math.PI;
  const prevBase = sample.prevBase;
  const prevShown = sample.prevShown;
  const headX = sample.headX;
  const headZ = sample.headZ;
  if (
    ![sample.x, sample.z, headX, headZ, prevBase, prevShown].every(
      (n) => typeof n === 'number' && Number.isFinite(n),
    )
  ) {
    return { base, shown: base };
  }
  const delta = wrapPi(base - prevBase);
  const fx = -Math.sin(prevShown);
  const fz = -Math.cos(prevShown);
  let dx = headX - sample.x;
  let dz = headZ - sample.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) return { base, shown: prevShown + delta };
  dx /= len;
  dz /= len;
  const facingHeadset = fx * dx + fz * dz > 0.15;
  return { base, shown: prevShown + (facingHeadset ? -delta : delta) };
}

/**
 * First-person Pico keeps the body on idle while the feet still move.
 * Play walk or run from that speed. An announced walk, run, or wave wins.
 * @param {string} id
 * @param {string|undefined} announced
 * @param {number} speedMps
 */
export function presenceAnimForPeer(id, announced, speedMps) {
  if (announced === 'walk' || announced === 'run' || announced === 'wave') return announced;
  if (id !== PICO_HOST_PRESENCE_ID) return announced || 'idle';
  const speed = typeof speedMps === 'number' && Number.isFinite(speedMps) ? speedMps : 0;
  if (speed < PICO_WALK_SPEED_MPS) return 'idle';
  if (speed >= PICO_RUN_SPEED_MPS) return 'run';
  return 'walk';
}

/**
 * One clothing slot on a presence peer. Peers can fetch only http(s) files.
 * @param {Record<string, unknown>|null|undefined} msg
 */
export function sanitizePresenceWear(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const slot = String(msg.slot || '');
  if (!PRESENCE_WEAR_SLOTS.includes(slot)) return null;
  const seq = Number(msg.seq);
  if (!Number.isFinite(seq)) return null;
  const partId = Number(msg.partId);
  let assetUrl = String(msg.assetUrl || '').trim().slice(0, 2048);
  if (assetUrl && !/^https?:\/\//i.test(assetUrl)) assetUrl = '';
  if (isLocalOnlyAvatarUrl(assetUrl)) assetUrl = '';
  return {
    slot,
    segment: msg.segment ? String(msg.segment).slice(0, 64) : '',
    partId: Number.isFinite(partId) && partId > 0 ? Math.floor(partId) : 0,
    label: String(msg.label || '').slice(0, 80),
    assetUrl,
    seq,
  };
}

/**
 * MSF Services.Presence block (OMB name-keyed Services object).
 * @param {{ connect: string, room: string, rootUrl?: string, namespace?: string }} opts
 */
export function buildPresenceServiceBlock(opts) {
  return {
    sNamespace: opts.namespace || 'com.opennexus.spacetime',
    sService: 'websocket',
    sConnect: opts.connect,
    sRootUrl: opts.rootUrl || '',
    sProtocol: SPACETIME_PRESENCE_PROTOCOL,
    sSpace: 'y-up',
    sRoom: opts.room,
    bAuth: false,
  };
}
