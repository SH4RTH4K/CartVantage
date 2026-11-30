import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** Return visible, keyboard-focusable elements inside a dialog container. */
export function getFocusableElements(container) {
  if (!container || typeof container.querySelectorAll !== 'function') {
    return [];
  }

  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (!el || el.getAttribute?.('aria-hidden') === 'true') {
      return false;
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    return true;
  });
}

/** Trap Tab navigation inside `container` and close on Escape. */
export function trapFocusKeyDown(event, container, onClose, doc = typeof document !== 'undefined' ? document : null) {
  if (!event) {
    return;
  }

  if (event.key === 'Escape') {
    event.preventDefault?.();
    onClose?.();
    return;
  }

  if (event.key !== 'Tab' || !container) {
    return;
  }

  const focusable = getFocusableElements(container);
  if (focusable.length === 0) {
    event.preventDefault?.();
    container.focus?.();
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = doc?.activeElement || null;
  const insideContainer = typeof container.contains === 'function' ? container.contains(active) : false;

  if (event.shiftKey) {
    if (!insideContainer || active === first) {
      event.preventDefault?.();
      last.focus?.();
    }
  } else if (!insideContainer || active === last) {
    event.preventDefault?.();
    first.focus?.();
  }
}

/**
 * Manage dialog focus trapping, Escape dismissal, and trigger focus restoration.
 */
export function useModalAccessibility({ open, containerRef, initialFocusRef = null, onClose }) {
  const previousFocusRef = useRef(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (typeof document === 'undefined' || !document || typeof window === 'undefined' || !window || typeof window.addEventListener !== 'function') {
      return undefined;
    }

    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const previous = previousFocusRef.current;
        previousFocusRef.current = null;
        if (previous && typeof previous.focus === 'function' && (previous.isConnected === undefined || previous.isConnected)) {
          previous.focus();
        }
      }
      return undefined;
    }

    wasOpenRef.current = true;
    previousFocusRef.current = document.activeElement;

    const focusTimer = window.setTimeout(() => {
      const container = containerRef?.current;
      if (!container) {
        return;
      }
      const initial = initialFocusRef?.current;
      if (initial && typeof initial.focus === 'function') {
        initial.focus();
        return;
      }
      const focusable = getFocusableElements(container);
      (focusable[0] || container).focus?.();
    }, 0);

    const handleKeyDown = (event) => {
      trapFocusKeyDown(event, containerRef?.current, onCloseRef.current, document);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, containerRef, initialFocusRef]);
}
