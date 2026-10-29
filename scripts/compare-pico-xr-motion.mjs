#!/usr/bin/env node
/**
 * Side-by-side: what Space-Time Pico sent, and how Space-Time XR shows it.
 *
 * Pico input is the presence pose file (the headset's position, yaw, and anim).
 * The XR column uses the same display math as the page, with each other
 * headset's view as the camera. After a hard refresh, RemoteLog lines tagged
 * "pico compare" are what that Galaxy page actually applied.
 *
 *   node scripts/compare-pico-xr-motion.mjs --seconds 20
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  PICO_HOST_PRESENCE_ID,
  picoDisplayYaw,
  presenceAnimForPeer,
} from '../src/library/spacetimePresenceProtocol.js';

const AVATAR_DIR = process.env.PRESENCE_AVATAR_DIR || '/tmp/spacetime-presence-avatars';
const OUT_DIR = `${process.env.HOME || '.'}/playtest-qa/pico-xr-compare`;
const seconds = Number(process.argv.find((a, i) => process.argv[i - 1] === '--seconds') || 20);

function loadPoses() {
  const out = [];
  let names = [];
  try {
    names = fs.readdirSync(AVATAR_DIR);
  } catch {
    return out;
  }
  for (const name of names) {
    if (!name.endsWith('.pose.json')) continue;
    try {
      const full = path.join(AVATAR_DIR, name);
      const snap = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (!snap?.pose) continue;
      out.push({ ...snap, mtime: fs.statSync(full).mtimeMs });
    } catch {
      /* mid-write */
    }
  }
  return out;
}

function bodyLook(yaw) {
  return [-Math.sin(yaw), -Math.cos(yaw)];
}

function chestLook(shown) {
  return [-Math.sin(shown), -Math.cos(shown)];
}

function dot(ax, az, bx, bz) {
  const len = Math.hypot(bx, bz);
  if (len < 1e-4) return null;
  return (ax * bx + az * bz) / len;
}

function verdict(chest) {
  if (chest == null) return 'still';
  if (chest > 0.5) return 'XR faces the step';
  if (chest < -0.5) return 'XR faces opposite the step';
  return 'XR chest is sideways to the step';
}

function fmt(n) {
  return Number.isFinite(n) ? n.toFixed(2) : 'na';
}

const viewers = new Map();
const started = Date.now();
let prev = null;
fs.mkdirSync(OUT_DIR, { recursive: true });
const outFile = path.join(OUT_DIR, `live-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`);
const lines = [];

function emit(line) {
  lines.push(line);
  console.log(line);
}

emit(`pico-xr compare ${new Date().toISOString()} dir=${AVATAR_DIR}`);
emit('time pico_xyz pico_yaw_deg pico_anim speed pico_faces xr_yaw_deg xr_anim xr_faces viewer verdict');

const timer = setInterval(() => {
  const snaps = loadPoses();
  const pico = snaps.find((s) => s.id === PICO_HOST_PRESENCE_ID);
  if (!pico?.pose?.p || pico.pose.p.length < 3) {
    if (Date.now() - started > seconds * 1000) finish();
    return;
  }
  const pose = pico.pose;
  const yaw = pose.yaw;
  const same = prev
    && prev.p[0] === pose.p[0]
    && prev.p[2] === pose.p[2]
    && prev.yaw === yaw
    && prev.anim === pose.anim;
  if (!same) {
    const now = Date.now();
    const dt = prev ? (now - prev.at) / 1000 : 0;
    const stepX = prev ? pose.p[0] - prev.p[0] : 0;
    const stepZ = prev ? pose.p[2] - prev.p[2] : 0;
    const speed = dt > 0 ? Math.hypot(stepX, stepZ) / dt : 0;
    const look = typeof yaw === 'number' ? bodyLook(yaw) : [0, 0];
    const picoDot = dot(look[0], look[1], stepX, stepZ);
    const heads = snaps.filter((s) => s.id !== PICO_HOST_PRESENCE_ID && now - s.mtime < 5000);
    const targets = heads.length ? heads : [{ id: 'no-headset', displayName: 'no headset yet', pose: {} }];
    for (const head of targets) {
      const view = head.pose.viewP || head.pose.p;
      const state = viewers.get(head.id) || {};
      const step = picoDisplayYaw({
        yaw,
        x: pose.p[0],
        z: pose.p[2],
        headX: view?.[0],
        headZ: view?.[2],
        prevBase: state.base,
        prevShown: state.shown,
      });
      viewers.set(head.id, { base: step.base, shown: step.shown });
      const shown = step.shown;
      const face = typeof shown === 'number' ? chestLook(shown) : [0, 0];
      const chestDot = dot(face[0], face[1], stepX, stepZ);
      const xrAnim = presenceAnimForPeer(pico.id, pose.anim, speed);
      const clock = new Date().toLocaleTimeString('en-US', { hour12: false, timeZone: 'America/New_York' });
      emit([
        clock,
        `${fmt(pose.p[0])},${fmt(pose.p[1])},${fmt(pose.p[2])}`,
        fmt(typeof yaw === 'number' ? (yaw * 180) / Math.PI : NaN),
        pose.anim || 'none',
        fmt(speed),
        picoDot == null ? 'still' : fmt(picoDot),
        fmt(typeof shown === 'number' ? (shown * 180) / Math.PI : NaN),
        xrAnim,
        chestDot == null ? 'still' : fmt(chestDot),
        head.displayName || head.id,
        verdict(chestDot),
      ].join(' '));
    }
    prev = { p: pose.p.slice(), yaw, anim: pose.anim, at: now };
  }
  if (Date.now() - started > seconds * 1000) finish();
}, 100);

function finish() {
  clearInterval(timer);
  fs.writeFileSync(outFile, `${lines.join('\n')}\n`);
  console.log(`wrote ${outFile}`);
  process.exit(0);
}
