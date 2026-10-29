import { describe, expect, it, beforeEach } from 'vitest';
import {
  acceptClothingPiece,
  acceptDressedAvatar,
  bodyRecordKind,
  isSoulboundBody,
  listWalletAvatars,
  readActiveWalletAvatar,
  setActiveWalletAvatar,
} from '../library/avatarWallet.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

describe('avatar wallet acceptance', () => {
  beforeEach(() => {
    globalThis.localStorage = memoryStorage();
  });

  it('indexes a piece under the slot the user confirms', async () => {
    const result = await acceptClothingPiece({
      slot: 'Hands',
      originPrompt: 'acid green gloves',
      displayName: 'black riding gloves',
      assetUrl: 'https://example.com/gloves.vrm',
      suggestGarmentName: async () => 'should-not-run',
    });
    expect(result.ok).toBe(true);
    expect(result.piece.name).toBe('black riding gloves');
    expect(result.piece.resellable).toBe(true);
    expect(result.piece.originPrompt).toBe('acid green gloves');
  });

  it('uses the picture name when the user has not typed one', async () => {
    const result = await acceptClothingPiece({
      slot: 'Chest',
      originPrompt: 'vest',
      displayName: '',
      previewUrl: 'https://example.com/vest.png',
      assetUrl: 'https://example.com/vest.vrm',
      suggestGarmentName: async () => 'long black coat',
    });
    expect(result.piece.name).toBe('long black coat');
  });

  it('keeps a selfie body and a gaussian body with the owner', () => {
    expect(bodyRecordKind({ avatarFromImage: true })).toBe('selfie');
    expect(bodyRecordKind({ gaussian: true })).toBe('gaussian');
    expect(bodyRecordKind({ creature: true })).toBe('stylized');
    expect(isSoulboundBody('selfie')).toBe(true);
    expect(isSoulboundBody('gaussian')).toBe(true);
    expect(isSoulboundBody('stylized')).toBe(false);
  });

  it('refuses a gaussian avatar until the head video and the body picture are named', () => {
    const refused = acceptDressedAvatar({
      name: 'Live face',
      avatarUrl: 'https://example.com/face.vrm',
      bodyKind: 'gaussian',
    });
    expect(refused.ok).toBe(false);
    expect(refused.reason).toBe('liveness');
    const missingBody = acceptDressedAvatar({
      name: 'Live face',
      avatarUrl: 'https://example.com/face.vrm',
      bodyKind: 'gaussian',
      livenessClip: { name: 'head-turn.mp4', size: 12 },
    });
    expect(missingBody.reason).toBe('body');
    expect(listWalletAvatars()).toHaveLength(0);
  });

  it('moves accepted pieces onto the dressed avatar', async () => {
    await acceptClothingPiece({
      slot: 'Shoes',
      displayName: 'boots',
      assetUrl: 'https://example.com/boots.vrm',
      suggestGarmentName: async () => '',
    });
    const saved = acceptDressedAvatar({
      name: 'Walker',
      avatarUrl: 'https://example.com/walker.vrm',
      bodyKind: 'selfie',
    });
    expect(saved.ok).toBe(true);
    expect(saved.avatar.soulbound).toBe(true);
    expect(saved.avatar.pieces.Shoes.name).toBe('boots');
    expect(readActiveWalletAvatar()?.id).toBe(saved.avatar.id);
    expect(listWalletAvatars()).toHaveLength(1);
    expect(setActiveWalletAvatar(saved.avatar.id)?.avatarUrl).toBe('https://example.com/walker.vrm');
  });
});
