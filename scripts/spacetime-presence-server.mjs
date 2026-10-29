#!/usr/bin/env node
/**
 * Space-Time Presence WebSocket + avatar blob server (DGX).
 * Rooms keyed by fabric room id; broadcasts peer join/leave/pose.
 *
 * Avatar bytes: PUT /presence/avatar/:id  OR  WS avatar-bin + binary frame.
 * Persisted under PRESENCE_AVATAR_DIR so restarts / reconnects keep VRMs.
 *
 * Listen: PRESENCE_PORT (default 8470)
 * Vite path: /__presence → this process (WS + HTTP).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';
import { URL } from 'node:url';
import {
  SPACETIME_PRESENCE_PATH,
  SPACETIME_PRESENCE_DEFAULT_PORT,
  makePresenceMessage,
  parsePresenceMessage,
  sanitizePresenceWear,
} from '../src/library/spacetimePresenceProtocol.js';

const PORT = Number(process.env.PRESENCE_PORT || SPACETIME_PRESENCE_DEFAULT_PORT);
const MAX_POSE_HZ = Number(process.env.PRESENCE_MAX_POSE_HZ || 20);
const MIN_POSE_MS = 1000 / Math.max(1, MAX_POSE_HZ);
const MAX_AVATAR_BYTES = Number(process.env.PRESENCE_MAX_AVATAR_BYTES || 96 * 1024 * 1024);
const AVATAR_DIR =
  process.env.PRESENCE_AVATAR_DIR ||
  '/tmp/spacetime-presence-avatars';

/** @typedef {{ id: string, displayName: string, avatarUrl: string, headsetId?: string, pose: object|null, lastPoseAt: number, ws: import('ws').WebSocket }} Peer */

/** @type {Map<string, Map<string, Peer>>} */
const rooms = new Map();
/** @type {Map<string, { buf: Buffer, mime: string, updatedAt: number }>} */
const avatars = new Map();
let walletAvatars = [];

fs.mkdirSync(AVATAR_DIR, { recursive: true });

function avatarFilePath(id) {
  const safe = String(id).replace(/[^A-Za-z0-9_-]/g, '');
  return path.join(AVATAR_DIR, `${safe}.bin`);
}

function avatarMetaPath(id) {
  const safe = String(id).replace(/[^A-Za-z0-9_-]/g, '');
  return path.join(AVATAR_DIR, `${safe}.json`);
}

function storeAvatar(id, buf, mime) {
  avatars.set(id, { buf, mime: mime || 'model/gltf-binary', updatedAt: Date.now() });
  try {
    fs.writeFileSync(avatarFilePath(id), buf);
    fs.writeFileSync(
      avatarMetaPath(id),
      JSON.stringify({ mime: mime || 'model/gltf-binary', bytes: buf.length }),
    );
  } catch (err) {
    console.warn('[presence] avatar disk write failed', err?.message || err);
  }
  const publicPath = `/presence/avatar/${id}?v=${Date.now()}`;
  broadcastAvatarReady(id, publicPath);
  return publicPath;
}

function loadAvatarsFromDisk() {
  try {
    const names = fs.readdirSync(AVATAR_DIR);
    for (const name of names) {
      if (!name.endsWith('.bin')) continue;
      const id = name.slice(0, -4);
      const buf = fs.readFileSync(path.join(AVATAR_DIR, name));
      let mime = 'model/gltf-binary';
      try {
        const meta = JSON.parse(fs.readFileSync(avatarMetaPath(id), 'utf8'));
        if (meta?.mime) mime = meta.mime;
      } catch {
        /* ignore */
      }
      avatars.set(id, { buf, mime, updatedAt: Date.now() });
    }
    if (avatars.size) console.log(`[presence] restored ${avatars.size} avatars from ${AVATAR_DIR}`);
  } catch (err) {
    console.warn('[presence] avatar restore failed', err?.message || err);
  }
}

loadAvatarsFromDisk();

function peerPublic(peer) {
  const worn = peer.worn && Object.keys(peer.worn).length ? peer.worn : undefined;
  return {
    id: peer.id,
    displayName: peer.displayName,
    avatarUrl: peer.avatarUrl,
    pose: peer.pose,
    worn,
  };
}

/** Keep a sleeping headset's last walker so switching headsets does not erase it. */
const REST_MS = 6 * 60 * 60 * 1000;
/** Visitors with no avatar are page clients. A close must remove their capsule. */
const releasedVisitors = new Set();
/** @type {Map<string, Map<string, { id: string, displayName: string, avatarUrl: string, headsetId?: string, pose: object, leftAt: number, room?: string }>>} */
const resting = new Map();

function poseFile(id) {
  return path.join(AVATAR_DIR, `${id}.pose.json`);
}

function rememberResting(roomKey, peer) {
  if (!roomKey || !peer?.id || !peer.pose) return;
  let bag = resting.get(roomKey);
  if (!bag) {
    bag = new Map();
    resting.set(roomKey, bag);
  }
  const snap = {
    id: peer.id,
    displayName: peer.displayName || 'Visitor',
    headsetId: peer.headsetId || '',
    avatarUrl:
      peer.avatarUrl || (avatars.has(peer.id) ? `/presence/avatar/${peer.id}` : ''),
    pose: peer.pose,
    worn: peer.worn && Object.keys(peer.worn).length ? peer.worn : undefined,
    leftAt: Date.now(),
    room: roomKey,
  };
  bag.set(peer.id, snap);
  try {
    fs.mkdirSync(AVATAR_DIR, { recursive: true });
    fs.writeFileSync(poseFile(peer.id), JSON.stringify(snap));
  } catch (err) {
    console.warn('[presence] pose save failed', err?.message || err);
  }
}

function forgetResting(roomKey, id) {
  resting.get(roomKey)?.delete(id);
}

function walkerReady(id, avatarUrl) {
  return Boolean(avatarUrl) || avatars.has(id);
}

function releaseVisitor(roomKey, id) {
  if (!id) return;
  forgetResting(roomKey, id);
  releasedVisitors.add(id);
  try {
    fs.unlinkSync(poseFile(id));
  } catch {
    /* no pose file */
  }
}

/**
 * Same headset picked another avatar: drop that headset's sleeping walker.
 * Other headsets keep the six-hour rest.
 * @param {string} roomKey
 * @param {string} headsetId
 * @param {string} keepId
 */
function releaseOtherHeadset(roomKey, headsetId, keepId) {
  if (!headsetId) return;
  const bag = resting.get(roomKey);
  if (!bag) return;
  for (const snap of [...bag.values()]) {
    if (!snap || snap.id === keepId || snap.headsetId !== headsetId) continue;
    releaseVisitor(roomKey, snap.id);
    const map = rooms.get(roomKey);
    if (map) {
      broadcast(map, '', makePresenceMessage('leave', { clientId: snap.id }));
    }
    console.log(`[presence] replaced resting headset=${headsetId} id=${snap.id}`);
  }
}

/**
 * Untagged restarts minted a new id and left the previous VRM asleep.
 * Same byte length is the same upload; keep the newest and drop the older copy.
 */
function dedupeUntaggedResting() {
  for (const [roomKey, bag] of resting) {
    /** @type {Map<string, object[]>} */
    const groups = new Map();
    for (const snap of bag.values()) {
      if (snap.headsetId) continue;
      const entry = avatars.get(snap.id);
      const key = entry ? `bytes:${entry.buf.length}` : '';
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(snap);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      group.sort((a, b) => (b.leftAt || 0) - (a.leftAt || 0));
      for (const old of group.slice(1)) {
        releaseVisitor(roomKey, old.id);
        console.log(`[presence] dropped duplicate resting id=${old.id}`);
      }
    }
  }
}

function sendReleased(ws) {
  if (ws.readyState !== 1) return;
  for (const id of releasedVisitors) {
    ws.send(JSON.stringify(makePresenceMessage('leave', { clientId: id })));
  }
}

function restingPeers(roomKey) {
  const bag = resting.get(roomKey);
  if (!bag) return [];
  const now = Date.now();
  const out = [];
  for (const [id, snap] of bag) {
    if (!snap?.pose || now - (snap.leftAt || 0) > REST_MS) {
      releaseVisitor(roomKey, id);
      continue;
    }
    out.push({
      id: snap.id,
      displayName: snap.displayName,
      avatarUrl: snap.avatarUrl,
      pose: snap.pose,
    });
  }
  return out;
}

function loadRestingFromDisk() {
  try {
    const names = fs.readdirSync(AVATAR_DIR);
    for (const name of names) {
      if (!name.endsWith('.pose.json')) continue;
      const snap = JSON.parse(fs.readFileSync(path.join(AVATAR_DIR, name), 'utf8'));
      if (!snap?.id || !snap?.pose || !snap?.room) continue;
      if (!walkerReady(snap.id, snap.avatarUrl)) {
        releaseVisitor(snap.room, snap.id);
        continue;
      }
      if (Date.now() - (snap.leftAt || 0) > REST_MS) {
        releaseVisitor(snap.room, snap.id);
        continue;
      }
      if (!snap.avatarUrl && avatars.has(snap.id)) {
        snap.avatarUrl = `/presence/avatar/${snap.id}`;
      }
      if (typeof snap.headsetId !== 'string') snap.headsetId = '';
      let bag = resting.get(snap.room);
      if (!bag) {
        bag = new Map();
        resting.set(snap.room, bag);
      }
      bag.set(snap.id, snap);
    }
    const n = [...resting.values()].reduce((sum, bag) => sum + bag.size, 0);
    if (n) console.log(`[presence] restored ${n} sleeping walkers`);
  } catch (err) {
    console.warn('[presence] pose restore failed', err?.message || err);
  }
}

loadRestingFromDisk();
dedupeUntaggedResting();

function roomPeers(room, roomKey) {
  const liveIds = new Set(room.keys());
  const live = [...room.values()].map(peerPublic);
  for (const snap of restingPeers(roomKey)) {
    if (!liveIds.has(snap.id)) live.push(snap);
  }
  return live;
}

/**
 * @param {Map<string, Peer>} room
 * @param {string} exceptId
 * @param {object} msg
 */
/** A client that stops reading must drop so its page can reconnect and publish again. */
const MAX_SEND_BUFFER = 256 * 1024;

function sendLive(sock, raw) {
  if (!sock || sock.readyState !== 1) return;
  if (sock.bufferedAmount > MAX_SEND_BUFFER) {
    try {
      sock.terminate();
    } catch {
      /* already gone */
    }
    return;
  }
  sock.send(raw);
}

function broadcast(room, exceptId, msg) {
  const raw = JSON.stringify(msg);
  for (const [id, peer] of room) {
    if (id === exceptId) continue;
    sendLive(peer.ws, raw);
  }
}

/** Notify every peer holding this client that avatarUrl changed. */
function broadcastAvatarReady(clientId, avatarUrl) {
  for (const room of rooms.values()) {
    const peer = room.get(clientId);
    if (!peer) continue;
    peer.avatarUrl = avatarUrl;
    broadcast(
      room,
      '',
      makePresenceMessage('avatar', { clientId, avatarUrl }),
    );
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('avatar too large'), { code: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const u = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const reqPath = u.pathname;

  if (req.method === 'GET' && (reqPath === '/' || reqPath === SPACETIME_PRESENCE_PATH)) {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('spacetime-presence ok\n');
    return;
  }

  if (reqPath === '/presence/wallet') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ avatars: walletAvatars }));
      return;
    }
    if (req.method === 'POST') {
      try {
        const raw = await readBody(req, 256 * 1024);
        const parsed = JSON.parse(raw.toString('utf8') || '{}');
        const rows = Array.isArray(parsed.avatars) ? parsed.avatars : [];
        walletAvatars = rows
          .filter((row) => row && typeof row.avatarUrl === 'string' && /^https?:\/\//i.test(row.avatarUrl))
          .slice(0, 24)
          .map((row) => ({
            id: String(row.id || '').slice(0, 80),
            name: String(row.name || 'Avatar').slice(0, 80),
            avatarUrl: String(row.avatarUrl).slice(0, 2048),
            active: row.active === true,
          }));
        res.writeHead(204);
        res.end();
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('bad wallet list');
      }
      return;
    }
  }

  const avatarMatch = reqPath.match(/^\/presence\/avatar\/([A-Za-z0-9_-]+)$/);
  if (avatarMatch) {
    const id = avatarMatch[1];
    if (req.method === 'GET') {
      const entry = avatars.get(id);
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('avatar not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': entry.mime || 'model/gltf-binary',
        'Cache-Control': 'no-store',
        'Content-Length': entry.buf.length,
      });
      res.end(entry.buf);
      return;
    }
    if (req.method === 'PUT') {
      try {
        const buf = await readBody(req, MAX_AVATAR_BYTES);
        if (!buf.length) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('empty body');
          return;
        }
        const mime = String(req.headers['content-type'] || 'model/gltf-binary').split(';')[0];
        const publicPath = storeAvatar(id, buf, mime);
        console.log(`[presence] avatar stored id=${id} bytes=${buf.length} mime=${mime} via=http`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: publicPath, bytes: buf.length }));
        return;
      } catch (err) {
        const code = err?.code === 413 ? 413 : 500;
        res.writeHead(code, { 'Content-Type': 'text/plain' });
        res.end(err?.message || 'upload failed');
        return;
      }
    }
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

const wss = new WebSocketServer({ server, path: SPACETIME_PRESENCE_PATH });

wss.on('connection', (ws) => {
  /** @type {Peer|null} */
  let peer = null;
  /** @type {string|null} */
  let roomKey = null;
  /** Pending WS binary avatar upload after avatar-bin JSON. */
  let pendingAvatarBytes = 0;
  let pendingAvatarMime = 'model/gltf-binary';

  ws.on('message', (data, isBinary) => {
    if (isBinary && pendingAvatarBytes > 0) {
      if (!peer) {
        pendingAvatarBytes = 0;
        return;
      }
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (buf.length > MAX_AVATAR_BYTES || buf.length !== pendingAvatarBytes) {
        pendingAvatarBytes = 0;
        ws.send(
          JSON.stringify(
            makePresenceMessage('error', { message: 'avatar binary size mismatch' }),
          ),
        );
        return;
      }
      const publicPath = storeAvatar(peer.id, buf, pendingAvatarMime);
      pendingAvatarBytes = 0;
      console.log(
        `[presence] avatar stored id=${peer.id} bytes=${buf.length} mime=${pendingAvatarMime} via=ws`,
      );
      ws.send(
        JSON.stringify(
          makePresenceMessage('avatar-stored', {
            clientId: peer.id,
            path: publicPath,
            bytes: buf.length,
          }),
        ),
      );
      return;
    }

    const msg = parsePresenceMessage(String(data));
    if (!msg) {
      ws.send(JSON.stringify(makePresenceMessage('error', { message: 'invalid message' })));
      return;
    }

    if (msg.type === 'hello') {
      const room = String(msg.fabricKey || msg.room || 'default').slice(0, 256);
      if (!rooms.has(room)) rooms.set(room, new Map());
      const map = rooms.get(room);

      if (peer && roomKey) {
        const prev = rooms.get(roomKey);
        if (prev) {
          prev.delete(peer.id);
          broadcast(prev, peer.id, makePresenceMessage('leave', { clientId: peer.id }));
          if (prev.size === 0) rooms.delete(roomKey);
        }
      }

      const id =
        typeof msg.clientId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(msg.clientId)
          ? msg.clientId
          : randomUUID();
      const headsetId =
        typeof msg.headsetId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(msg.headsetId)
          ? msg.headsetId
          : '';
      let avatarUrl = String(msg.avatarUrl || '').slice(0, 2048);
      if (avatarUrl.startsWith('blob:') || avatarUrl.startsWith('file:')) avatarUrl = '';
      if (avatars.has(id) && !avatarUrl) avatarUrl = `/presence/avatar/${id}`;

      const stolen = map.get(id);
      if (stolen && stolen.ws !== ws) {
        try {
          stolen.ws.close();
        } catch {
          /* ignore */
        }
        map.delete(id);
      }

      peer = {
        id,
        displayName: String(msg.displayName || 'Visitor').slice(0, 64),
        headsetId,
        avatarUrl,
        pose: null,
        lastPoseAt: 0,
        ws,
      };
      roomKey = room;
      map.set(id, peer);
      forgetResting(room, id);
      releasedVisitors.delete(id);
      releaseOtherHeadset(room, headsetId, id);

      ws.send(
        JSON.stringify(
          makePresenceMessage('welcome', {
            clientId: id,
            room,
            peers: roomPeers(map, room).filter((p) => p.id !== id),
            avatarUploadPath: `/presence/avatar/${id}`,
            avatarReady: avatars.has(id),
          }),
        ),
      );
      sendReleased(ws);
      broadcast(map, id, makePresenceMessage('join', { peer: peerPublic(peer) }));
      console.log(`[presence] join room=${room} id=${id} peers=${map.size}`);
      return;
    }

    if (!peer || !roomKey) {
      ws.send(JSON.stringify(makePresenceMessage('error', { message: 'send hello first' })));
      return;
    }

    const map = rooms.get(roomKey);
    if (!map) return;

    if (msg.type === 'avatar-bin') {
      const bytes = Number(msg.bytes) || 0;
      if (bytes <= 0 || bytes > MAX_AVATAR_BYTES) {
        console.warn(
          `[presence] invalid avatar-bin size bytes=${msg.bytes} parsed=${bytes} max=${MAX_AVATAR_BYTES} peer=${peer?.id}`,
        );
        ws.send(JSON.stringify(makePresenceMessage('error', { message: 'invalid avatar-bin size' })));
        return;
      }
      pendingAvatarBytes = bytes;
      pendingAvatarMime = String(msg.mime || 'model/gltf-binary').split(';')[0];
      return;
    }

    if (msg.type === 'pose') {
      const now = Date.now();
      if (now - peer.lastPoseAt < MIN_POSE_MS) return;
      peer.lastPoseAt = now;
      const p = Array.isArray(msg.p) ? msg.p.slice(0, 3).map(Number) : null;
      const q = Array.isArray(msg.q) ? msg.q.slice(0, 4).map(Number) : null;
      const yaw = typeof msg.yaw === 'number' ? msg.yaw : null;
      if (!p || p.some((n) => !Number.isFinite(n))) return;
      peer.pose = {
        t: typeof msg.t === 'number' ? msg.t : now,
        p,
        q: q && q.every((n) => Number.isFinite(n)) ? q : undefined,
        yaw: yaw != null && Number.isFinite(yaw) ? yaw : undefined,
      };
      if (
        msg.anim === 'idle' ||
        msg.anim === 'walk' ||
        msg.anim === 'run' ||
        msg.anim === 'wave'
      ) {
        peer.pose.anim = msg.anim;
      }
      const viewP = Array.isArray(msg.viewP) ? msg.viewP.slice(0, 3).map(Number) : null;
      const viewYaw = typeof msg.viewYaw === 'number' ? msg.viewYaw : null;
      if (viewP && viewP.length >= 3 && viewP.every((n) => Number.isFinite(n))) {
        peer.pose.viewP = viewP;
        if (viewYaw != null && Number.isFinite(viewYaw)) peer.pose.viewYaw = viewYaw;
      }
      let avatarUrl = typeof msg.avatarUrl === 'string' ? msg.avatarUrl.slice(0, 2048) : '';
      if (avatarUrl.startsWith('blob:') || avatarUrl.startsWith('file:')) avatarUrl = '';
      if (avatarUrl) peer.avatarUrl = avatarUrl;
      else if (avatars.has(peer.id)) peer.avatarUrl = `/presence/avatar/${peer.id}`;
      if (roomKey) rememberResting(roomKey, peer);

      broadcast(
        map,
        peer.id,
        makePresenceMessage('pose', {
          clientId: peer.id,
          ...peer.pose,
          avatarUrl: peer.avatarUrl || undefined,
        }),
      );
      return;
    }

    if (msg.type === 'wear') {
      const wear = sanitizePresenceWear(msg);
      if (!wear) return;
      if (!peer.worn) peer.worn = {};
      const prev = peer.worn[wear.slot];
      if (prev && prev.seq > wear.seq) return;
      if (wear.assetUrl || wear.label) peer.worn[wear.slot] = wear;
      else delete peer.worn[wear.slot];
      if (roomKey) rememberResting(roomKey, peer);
      broadcast(
        map,
        peer.id,
        makePresenceMessage('wear', { clientId: peer.id, ...wear }),
      );
      return;
    }

    ws.send(JSON.stringify(makePresenceMessage('error', { message: `unknown type ${msg.type}` })));
  });

  ws.on('close', () => {
    if (!peer || !roomKey) return;
    const map = rooms.get(roomKey);
    if (!map) return;
    const current = map.get(peer.id);
    if (current && current.ws !== ws) return;
    map.delete(peer.id);
    if (walkerReady(peer.id, peer.avatarUrl)) {
      rememberResting(roomKey, peer);
      console.log(
        `[presence] asleep room=${roomKey} id=${peer.id} live=${map.size} kept=${resting.get(roomKey)?.size || 0}`,
      );
    } else {
      releaseVisitor(roomKey, peer.id);
      broadcast(map, peer.id, makePresenceMessage('leave', { clientId: peer.id }));
      console.log(`[presence] leave room=${roomKey} id=${peer.id} visitor live=${map.size}`);
    }
    if (map.size === 0) rooms.delete(roomKey);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `spacetime-presence ws://0.0.0.0:${PORT}${SPACETIME_PRESENCE_PATH} + /presence/avatar/:id (max ${MAX_POSE_HZ} Hz)`,
  );
});
