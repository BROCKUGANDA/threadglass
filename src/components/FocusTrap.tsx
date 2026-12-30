import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

function getFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if ((el as HTMLElement & { hidden?: boolean }).hidden) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  });
}

/**
 * Keyboard focus trap for modal overlays: Tab/Shift+Tab cycles inside the
 * container, focus is restored to the opener on close, and background
 * siblings are marked inert while an aria-modal overlay is open.
 */
export function useFocusTrap(active: boolean, inertBackground = false) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) return undefined;
    const root = ref.current;
    if (!root) return undefined;
    const prev = document.activeElement as HTMLElement | null;

    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const list = getFocusables(root);
      if (list.length === 0) {
        event.preventDefault();
        return;
      }
      const current = document.activeElement;
      const idx = list.indexOf(current as HTMLElement);
      if (event.shiftKey) {
        if (idx <= 0) {
          event.preventDefault();
          list[list.length - 1].focus();
        }
      } else if (idx === -1 || idx === list.length - 1) {
        event.preventDefault();
        list[0].focus();
      }
    };

    const inertSiblings: HTMLElement[] = [];
    if (inertBackground && root.parentElement) {
      for (const child of Array.from(root.parentElement.children)) {
        if (
          child !== root &&
          child instanceof HTMLElement &&
          !child.hasAttribute('inert') &&
          !child.hasAttribute('aria-live') &&
          !child.querySelector('[aria-live]')
        ) {
          child.setAttribute('inert', '');
          inertSiblings.push(child);
        }
      }
    }

    window.addEventListener('keydown', trap);

    const tick = window.setTimeout(() => {
      const activeEl = document.activeElement;
      if (!root.contains(activeEl)) {
        const list = getFocusables(root);
        const target = list[0];
        if (target) target.focus();
      }
    }, 0);

    return () => {
      window.clearTimeout(tick);
      window.removeEventListener('keydown', trap);
      for (const child of inertSiblings) child.removeAttribute('inert');
      if (prev && prev !== document.body && document.body.contains(prev)) {
        try {
          prev.focus();
        } catch {
          // opener may be gone; nothing to restore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, inertBackground]);

  return ref;
}
