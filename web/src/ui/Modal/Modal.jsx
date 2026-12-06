import { useEffect, useRef } from 'react';
import styles from './modal.module.css';

export default function Modal({ isOpen, onClose, title, children, closeOnOverlay = false, className, headerActions }) {
  // The browser's "click" fires on the nearest common ancestor of the
  // mousedown and mouseup targets — so dragging a resize handle (e.g. inside
  // TextArea) past the modal's edge ends the gesture over the overlay, and a
  // naive target check on click alone would misread that as a dismiss click.
  // Requiring the press to have *also* started on the overlay rules that out.
  const pressedOnOverlay = useRef(false);
  // ESC dismisses, wherever focus happens to be — listening on the document
  // rather than the modal covers the read-only textareas most of these panels
  // are made of. Here rather than per-modal, so every modal behaves the same.
  useEffect(() => {
    if (!isOpen || !onClose) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Prevent touchmove on the background; allow it on scrollable content
  // (textarea/input/select, or anything that actually scrolls).
  useEffect(() => {
    if (!isOpen) return undefined;
    const isScrollable = (el) => {
      if (!el) return false;
      const style = window.getComputedStyle(el);
      return (style.overflowY === 'auto' || style.overflowY === 'scroll') && el.scrollHeight > el.clientHeight;
    };
    const allowTags = ['TEXTAREA', 'INPUT', 'SELECT'];
    const handleTouchMove = (event) => {
      let el = event.target;
      while (el && el !== document.body) {
        if (allowTags.includes(el.tagName) || isScrollable(el)) return;
        el = el.parentElement;
      }
      event.preventDefault();
    };
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('touchmove', handleTouchMove);
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleOverlayMouseDown = (event) => {
    pressedOnOverlay.current = event.target === event.currentTarget;
  };

  const handleOverlayClick = (event) => {
    if (closeOnOverlay && pressedOnOverlay.current && event.target === event.currentTarget) onClose();
  };

  return (
    <div className={styles.overlay} onMouseDown={handleOverlayMouseDown} onClick={handleOverlayClick}>
      <div className={[styles.modal, className].filter(Boolean).join(' ')}>
        <div className={styles.header}>
          {title && <span className={styles.title}>{title}</span>}
          {/* headerActions: extra buttons for this modal, left of the close button. */}
          <div className={styles.headerButtons}>
            {headerActions}
            <button className={styles.closeButton} onClick={onClose} disabled={!onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>
        <div className={styles.content}>{children}</div>
      </div>
    </div>
  );
}
