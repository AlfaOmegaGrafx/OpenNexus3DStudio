import { describe, expect, it } from 'vitest';
import {
  buildPresenceServiceBlock,
  isLocalOnlyAvatarUrl,
  PICO_HOST_PRESENCE_ID,
  presenceAnimForPeer,
  picoDisplayYaw,
  presencePoseForPeer,
  makePresenceMessage,
  parsePresenceMessage,
  presenceRoomKey,
  presenceWsUrlFromFabric,
  readPresenceService,
  resolveAvatarUploadUrl,
  resolvePeerAvatarFetchUrl,
  resolvePresenceConnectUrl,
  SPACETIME_PRESENCE_PROTOCOL,
} from '../library/spacetimePresenceProtocol.js';

describe('spacetimePresenceProtocol', () => {
  it('builds OMB Services.Presence block', () => {
    const block = buildPresenceServiceBlock({
      connect: 'wss://192.168.1.32:8470/presence',
      room: 'spacetimefabric/scene-1',
      rootUrl: 'https://192.168.1.32:8453',
    });
    expect(block.sProtocol).toBe(SPACETIME_PRESENCE_PROTOCOL);
    expect(block.sSpace).toBe('y-up');
    expect(block.sService).toBe('websocket');
    expect(block.sConnect).toContain('8470');
  });

  it('reads Presence from name-keyed Services (not array)', () => {
    expect(readPresenceService({ Services: [] })).toBeNull();
    expect(
      readPresenceService({
        Services: { Presence: { sConnect: 'wss://x/presence' } },
      })?.sConnect,
    ).toBe('wss://x/presence');
  });

  it('prefers Vite /__presence on :3000', () => {
    const prev = globalThis.window;
    globalThis.window = { location: { protocol: 'https:', hostname: '192.168.1.32', port: '3000' } };
    expect(
      resolvePresenceConnectUrl(
        { sConnect: 'wss://192.168.1.32:8470/presence' },
        'https://192.168.1.32:8453/fabric/sneeze.msf?root=1',
      ),
    ).toBe('wss://192.168.1.32:3000/__presence');
    globalThis.window = prev;
  });

  it('derives room key and rewrites connect host to fabric host', () => {
    const prev = globalThis.window;
    globalThis.window = undefined;
    const fabric = 'https://192.168.1.32:8453/fabric/sneeze.msf?root=1';
    expect(presenceRoomKey(fabric)).toBe('scene-1');
    expect(presenceRoomKey(fabric, { container: 'spacetimefabric/scene-1' })).toBe(
      'spacetimefabric/scene-1',
    );
    expect(presenceWsUrlFromFabric(fabric)).toBe('wss://192.168.1.32:8470/presence');
    expect(
      resolvePresenceConnectUrl(
        { sConnect: 'wss://dgx.example.net:8470/presence' },
        fabric,
      ),
    ).toBe('wss://192.168.1.32:8470/presence');
    globalThis.window = prev;
  });

  it('round-trips pose messages with optional viewpoint', () => {
    const raw = JSON.stringify(
      makePresenceMessage('pose', {
        clientId: 'a',
        p: [1, 0, 2],
        yaw: 0.5,
        viewP: [3, 0, 4],
        viewYaw: 1.2,
        anim: 'walk',
      }),
    );
    const msg = parsePresenceMessage(raw);
    expect(msg?.type).toBe('pose');
    expect(msg?.viewP).toEqual([3, 0, 4]);
    expect(msg?.viewYaw).toBe(1.2);
    expect(msg?.anim).toBe('walk');
  });

  it('turns the Pico avatar 180° and keeps its position', () => {
    const ay = 5.2208;
    const shown = presencePoseForPeer(PICO_HOST_PRESENCE_ID, [-1.559, 0.493, -1.188], ay);
    expect(shown.p).toEqual([-1.559, 0.493, -1.188]);
    expect(shown.yaw).toBeCloseTo(ay + Math.PI);
    const galaxy = presencePoseForPeer('caafcf39-f803-4bb5-8e7e-f85571827041', [1, 2, 3], 0.4);
    expect(galaxy).toEqual({ p: [1, 2, 3], yaw: 0.4 });
  });

  it('reverses the Pico turn while the chest points at the Space-Time XR headset', () => {
    const first = picoDisplayYaw({ yaw: 0, x: 0, z: 0, headX: 0, headZ: -2 });
    expect(first.shown).toBeCloseTo(Math.PI);
    const behind = picoDisplayYaw({
      yaw: 0.4,
      x: 0,
      z: 0,
      headX: 0,
      headZ: -2,
      prevBase: first.base,
      prevShown: first.shown,
    });
    expect(behind.shown).toBeCloseTo(first.shown + 0.4);
    const facing = picoDisplayYaw({
      yaw: 0.4,
      x: 0,
      z: 0,
      headX: 0,
      headZ: 2,
      prevBase: first.base,
      prevShown: first.shown,
    });
    expect(facing.shown).toBeCloseTo(first.shown - 0.4);
  });

  it('plays walk when first-person Pico announces idle while the feet move', () => {
    expect(presenceAnimForPeer(PICO_HOST_PRESENCE_ID, 'idle', 0)).toBe('idle');
    expect(presenceAnimForPeer(PICO_HOST_PRESENCE_ID, 'idle', 2.4)).toBe('walk');
    expect(presenceAnimForPeer(PICO_HOST_PRESENCE_ID, 'idle', 4.8)).toBe('run');
    expect(presenceAnimForPeer(PICO_HOST_PRESENCE_ID, 'walk', 0.1)).toBe('walk');
    expect(presenceAnimForPeer(PICO_HOST_PRESENCE_ID, 'wave', 2.4)).toBe('wave');
    expect(presenceAnimForPeer('caafcf39-f803-4bb5-8e7e-f85571827041', 'idle', 2.4)).toBe('idle');
  });

  it('maps server avatar paths through Vite /__presence', () => {
    expect(isLocalOnlyAvatarUrl('blob:https://x/1')).toBe(true);
    expect(isLocalOnlyAvatarUrl('https://cdn/a.vrm')).toBe(false);
    const ws = 'wss://192.168.1.32:3000/__presence';
    expect(resolvePeerAvatarFetchUrl('/presence/avatar/abc', ws)).toBe(
      'https://192.168.1.32:3000/__presence/avatar/abc',
    );
    expect(resolveAvatarUploadUrl(ws, 'abc', '/presence/avatar/abc')).toBe(
      'https://192.168.1.32:3000/__presence/avatar/abc',
    );
  });
});
