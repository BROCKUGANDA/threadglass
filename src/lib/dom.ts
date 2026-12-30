/**
 * DOM focus helpers shared by modal/drawer keyboard handling.
 */

const NON_EDITING_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'file',
  'hidden',
  'image',
  'radio',
  'reset',
  'submit',
]);

/**
 * True when keyboard focus sits inside a text-editing control, so global
 * shortcuts (Escape closing a modal or drawer) must not fire mid-input.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const el = target as HTMLElement;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type?.toLowerCase();
    return !NON_EDITING_INPUT_TYPES.has(type);
  }
  return el.isContentEditable === true;
}
