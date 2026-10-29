import { useEffect, useRef, useState } from 'react';
import { useTask } from '../context/TaskContext.jsx';
import { APPEARANCE_SLOTS } from '../library/appearanceClothing.js';
import { acceptClothingPiece, acceptDressedAvatar, bodyRecordKind } from '../library/avatarWallet.js';
import { gaussianResultUrl, startGaussianAvatar } from '../library/gaussianAvatarBuild.js';
import { suggestGarmentName } from '../library/garmentNameSuggestion.js';
import './AvatarAcceptHost.css';

const PIECE_EVENT = 'opennexus-accept-piece';
const AVATAR_EVENT = 'opennexus-accept-avatar';

function pictureUrl(previewUrl, assetUrl) {
  const preview = String(previewUrl || '');
  if (/\.(png|jpe?g|webp)(\?|$)/i.test(preview)) return preview;
  const asset = String(assetUrl || '');
  if (/\.(png|jpe?g|webp)(\?|$)/i.test(asset)) return asset;
  return '';
}

/**
 * Asks for the name and slot when a piece or dressed avatar is brought
 * into OpenNexus 3D. Clothing Studio generation does not open this.
 */
export default function AvatarAcceptHost() {
  const [piece, setPiece] = useState(null);
  const [avatar, setAvatar] = useState(null);
  const [name, setName] = useState('');
  const [slot, setSlot] = useState('Chest');
  const [note, setNote] = useState('');
  const [clip, setClip] = useState(null);
  const [bodyFile, setBodyFile] = useState(null);
  const [gaussianTaskId, setGaussianTaskId] = useState('');
  const [busy, setBusy] = useState(false);
  const { tasks, createTask, startTask } = useTask();
  const acceptedGaussian = useRef(new Set());

  useEffect(() => {
    const onPiece = (ev) => {
      const detail = ev.detail || {};
      setAvatar(null);
      setPiece(detail);
      setName(String(detail.originName || ''));
      setSlot(APPEARANCE_SLOTS.includes(detail.slot) ? detail.slot : 'Chest');
      setNote('');
      setClip(null);
      setBodyFile(null);
    };
    const onAvatar = (ev) => {
      const detail = ev.detail || {};
      if (acceptedGaussian.current.has(detail.avatarUrl)) return;
      setPiece(null);
      setAvatar(detail);
      setName(String(detail.originName || ''));
      setNote('');
      setClip(null);
      setBodyFile(null);
    };
    window.addEventListener(PIECE_EVENT, onPiece);
    window.addEventListener(AVATAR_EVENT, onAvatar);
    return () => {
      window.removeEventListener(PIECE_EVENT, onPiece);
      window.removeEventListener(AVATAR_EVENT, onAvatar);
    };
  }, []);

  useEffect(() => {
    if (!gaussianTaskId) return;
    const done = (tasks || []).find((row) => row.id === gaussianTaskId && row.status === 'completed');
    const url = gaussianResultUrl(done);
    if (!url) return;
    const result = acceptDressedAvatar({
      name,
      avatarUrl: url,
      bodyKind: 'gaussian',
      livenessClip: clip ? { name: clip.name, size: clip.size } : null,
      bodyClip: bodyFile ? { name: bodyFile.name, size: bodyFile.size } : null,
    });
    if (result.ok) {
      acceptedGaussian.current.add(url);
      setGaussianTaskId('');
      setAvatar(null);
      setNote('');
    }
  }, [tasks, gaussianTaskId, name, clip, bodyFile]);

  if (!piece && !avatar) return null;

  const suggest = async () => {
    const url = pictureUrl(piece?.previewUrl, piece?.assetUrl);
    if (!url) {
      setNote('This piece has no picture to name from. Type a name.');
      return;
    }
    setBusy(true);
    setNote('');
    const suggested = await suggestGarmentName(url);
    setBusy(false);
    if (!suggested) {
      setNote('The picture could not be named. Type a name.');
      return;
    }
    setName(suggested);
  };

  const acceptPiece = async () => {
    setBusy(true);
    const result = await acceptClothingPiece({
      slot,
      originPrompt: piece?.originName || '',
      displayName: name,
      assetUrl: piece?.assetUrl || '',
      previewUrl: pictureUrl(piece?.previewUrl, piece?.assetUrl),
    });
    setBusy(false);
    if (!result.ok) {
      setNote('Choose a slot and a name before this piece is indexed.');
      return;
    }
    setPiece(null);
  };

  const acceptAvatar = async () => {
    const kind = avatar?.bodyKind || bodyRecordKind({});
    if (kind === 'gaussian') {
      const headVideo = clip && String(clip.type || '').startsWith('video/') ? clip : null;
      const bodyImage = bodyFile && String(bodyFile.type || '').startsWith('image/') ? bodyFile : null;
      const bodyVideo = bodyFile && String(bodyFile.type || '').startsWith('video/') ? bodyFile : null;
      if (!headVideo || (!bodyImage && !bodyVideo)) {
        setNote('A gaussian avatar needs a head-turn video and a body picture or body video.');
        return;
      }
      setBusy(true);
      try {
        const task = await startGaussianAvatar({
          createTask,
          startTask,
          bodyImage,
          bodyVideo,
          headVideo,
        });
        setGaussianTaskId(task?.id || '');
        setNote('The gaussian avatar is being built from the head-turn video and the body picture.');
      } catch (err) {
        setNote(err?.message || 'The gaussian avatar could not be started.');
      }
      setBusy(false);
      return;
    }
    const result = acceptDressedAvatar({
      name,
      avatarUrl: avatar?.avatarUrl || '',
      bodyKind: kind,
      livenessClip: clip ? { name: clip.name, size: clip.size } : null,
      bodyClip: bodyFile ? { name: bodyFile.name, size: bodyFile.size } : null,
    });
    if (!result.ok && result.reason === 'liveness') {
      setNote('A gaussian avatar needs a head-turn video before it can be accepted.');
      return;
    }
    if (!result.ok && result.reason === 'body') {
      setNote('A gaussian avatar needs a body picture or body video.');
      return;
    }
    if (!result.ok) {
      setNote('This avatar needs a file before it can be accepted.');
      return;
    }
    setAvatar(null);
  };

  return (
    <div className="avatar-accept-backdrop" role="presentation">
      <form
        className="avatar-accept-panel"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (piece) void acceptPiece();
          else void acceptAvatar();
        }}
      >
        <h2>{piece ? 'Accept this piece' : 'Accept this avatar'}</h2>
        {piece ? (
          <p className="avatar-accept-origin">
            Clothing Studio prompt: {piece.originName || 'untitled'}
          </p>
        ) : (
          <p className="avatar-accept-origin">
            {avatar?.bodyKind === 'selfie' && 'A selfie body stays with this wallet.'}
            {avatar?.bodyKind === 'gaussian' && 'A gaussian avatar stays with this wallet. Add a head-turn video and a body picture or body video.'}
            {avatar?.bodyKind === 'stylized' && 'A stylized character can be resold later.'}
            {avatar?.bodyKind === 'body' && 'This body stays with this wallet. Accepted pieces move with it.'}
          </p>
        )}
        <label>
          Name
          <input value={name} onChange={(ev) => setName(ev.target.value)} />
        </label>
        {piece ? (
          <label>
            Slot
            <select value={slot} onChange={(ev) => setSlot(ev.target.value)}>
              {APPEARANCE_SLOTS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
        ) : null}
        {avatar?.bodyKind === 'gaussian' ? (
          <>
            <label>
              Head-turn video
              <input
                type="file"
                accept="video/*"
                onChange={(ev) => setClip(ev.target.files?.[0] || null)}
              />
            </label>
            <label>
              Body picture or video
              <input
                type="file"
                accept="image/*,video/*"
                onChange={(ev) => setBodyFile(ev.target.files?.[0] || null)}
              />
            </label>
          </>
        ) : null}
        {note ? <p className="avatar-accept-note">{note}</p> : null}
        <div className="avatar-accept-actions">
          {piece ? (
            <button type="button" onClick={() => void suggest()} disabled={busy}>
              Name from the picture
            </button>
          ) : null}
          <button type="button" onClick={() => { setPiece(null); setAvatar(null); }}>
            Not now
          </button>
          <button type="submit" disabled={busy || Boolean(gaussianTaskId)}>Accept</button>
        </div>
      </form>
    </div>
  );
}
