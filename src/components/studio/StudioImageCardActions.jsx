import React from 'react';

/**
 * Upload, lock, and re-run for an image card. Same controls as a clothing card.
 *
 * @param {{
 *   running?: boolean,
 *   locked?: boolean,
 *   onUpload?: (file: File) => void,
 *   onLockChange?: (locked: boolean) => void,
 *   onRerun?: () => void,
 *   rerunTitle?: string,
 *   uploadTitle?: string,
 * }} props
 */
export default function StudioImageCardActions({
  running = false,
  locked = false,
  onUpload,
  onLockChange,
  onRerun,
  rerunTitle = 'Re-run this card',
  uploadTitle = 'Upload a picture for this card. The next run uses this picture.',
}) {
  return (
    <>
      {typeof onUpload === 'function' ? (
        <>
          <button
            type="button"
            className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
            disabled={running}
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.nextElementSibling?.click();
            }}
            title={uploadTitle}
          >
            Upload image
          </button>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style={{ display: 'none' }}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              e.stopPropagation();
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onUpload(file);
            }}
          />
        </>
      ) : null}
      {typeof onLockChange === 'function' ? (
        <button
          type="button"
          className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
          disabled={running}
          aria-pressed={locked}
          onClick={(e) => {
            e.stopPropagation();
            onLockChange(!locked);
          }}
          title={
            locked
              ? 'Unlock this card so the next run generates it'
              : 'Lock this card. A full run, continue, or re-run skips it.'
          }
        >
          {locked ? 'Locked' : 'Lock'}
        </button>
      ) : null}
      {typeof onRerun === 'function' ? (
        <button
          type="button"
          className="studio-btn ghost studio-rerun-btn studio-rerun-btn--compact"
          disabled={running || locked}
          onClick={(e) => {
            e.stopPropagation();
            onRerun();
          }}
          title={rerunTitle}
        >
          Re-run
        </button>
      ) : null}
    </>
  );
}
