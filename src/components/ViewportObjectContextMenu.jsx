import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './ViewportObjectContextMenu.css';
import { clampMenuPosition } from '../library/viewportContextMenuModel.js';

/**
 * Right-click menu for viewport objects. Closes on Esc, outside click, resize,
 * or after an action; always kept on-screen.
 */
export default function ViewportObjectContextMenu({ x, y, title, items, onAction, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    const w = el?.offsetWidth || 200;
    const h = el?.offsetHeight || 300;
    setPos(clampMenuPosition(x, y, w, h, window.innerWidth, window.innerHeight));
  }, [x, y, items]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const onResize = () => onClose();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onResize);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onResize);
    };
  }, [onClose]);

  let lastGroup = null;
  const menu = (
    <div
      ref={ref}
      className="vp-ctx-menu"
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {title && <div className="vp-ctx-title" title={title}>{title}</div>}
      {items.map((item) => {
        if (item.separator) return <div key={item.id} className="vp-ctx-sep" />;
        const header = item.group && item.group !== lastGroup
          ? <div key={`${item.id}-h`} className="vp-ctx-group">{item.group}</div>
          : null;
        lastGroup = item.group || null;
        return (
          <React.Fragment key={item.id}>
            {header}
            <button
              type="button"
              role={item.group ? 'menuitemradio' : 'menuitem'}
              aria-checked={item.group ? Boolean(item.checked) : undefined}
              className={`vp-ctx-item${item.checked ? ' is-checked' : ''}`}
              disabled={Boolean(item.disabled)}
              data-id={item.id}
              onClick={() => {
                if (item.disabled) return;
                onAction(item.id);
                onClose();
              }}
            >
              <span className="vp-ctx-check">{item.checked ? '✓' : ''}</span>
              {item.label}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(menu, document.body) : menu;
}
