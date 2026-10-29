import React, { useEffect, useState } from 'react';
import { resolveTaskModelUrl } from '../../library/taskModelUrl.js';
import { get3daigcAuthHeaders } from '../../library/taskManager.js';
import { isStudioUploadUrl, resolveStudioUploadUrl } from '../../library/studioUploadStore.js';
import ImagePanelPreview from '../ImagePanelPreview.jsx';

/** Auth-fetch image thumb for Studio galleries; click enlarges like Task Manager Completed. */
export default function StudioAuthenticatedThumb({ imageUrl, apiEndpoint, label }) {
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let revoked = false;
    let objectUrl = null;
    if (!imageUrl) {
      setSrc(null);
      setError(null);
      return undefined;
    }
    const absolute = resolveTaskModelUrl(imageUrl, apiEndpoint) || imageUrl;
    (async () => {
      try {
        if (isStudioUploadUrl(imageUrl)) {
          const stored = await resolveStudioUploadUrl(imageUrl);
          if (revoked) {
            if (stored?.startsWith('blob:')) URL.revokeObjectURL(stored);
            return;
          }
          if (!stored) {
            setSrc(null);
            setError('Uploaded image is no longer on this browser. Upload it again.');
            return;
          }
          objectUrl = stored;
          setSrc(stored);
          setError(null);
          return;
        }
        const headers =
          absolute.startsWith('blob:') || absolute.startsWith('data:')
            ? {}
            : get3daigcAuthHeaders();
        const response = await fetch(absolute, { headers });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const type = response.headers.get('content-type') || '';
        if (type.includes('text/html')) {
          throw new Error('Image URL returned HTML (check API proxy)');
        }
        const blob = await response.blob();
        // SPA fallback sometimes lies with 200 + octet-stream-ish HTML
        if (blob.type.includes('text/html') || blob.size < 32) {
          const head = await blob.slice(0, 16).text();
          if (/^\s*<(!DOCTYPE|html)/i.test(head)) {
            throw new Error('Image URL returned HTML (check API proxy)');
          }
        }
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
        setError(null);
      } catch (err) {
        if (!revoked) {
          setSrc(null);
          setError(err?.message || 'Preview unavailable');
        }
      }
    })();
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageUrl, apiEndpoint]);

  return (
    <figure className="studio-view-thumb">
      {src ? (
        <ImagePanelPreview src={src} alt={label || 'view'} />
      ) : (
        <div className="studio-image-preview-loading">{error || '…'}</div>
      )}
      {label ? <figcaption>{label}</figcaption> : null}
    </figure>
  );
}
