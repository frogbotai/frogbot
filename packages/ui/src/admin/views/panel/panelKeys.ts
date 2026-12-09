/** Whether `target` sits in an open modal, dialog or popup. */
export function isInsideOpenModal(target: Element | null): boolean {
  return Boolean(target?.closest('.payload__modal-item, [role="dialog"], .popup__content'));
}

/** Whether `target` is a field being typed in. */
export function isTyping(target: EventTarget | null): target is HTMLElement {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || Boolean(target.closest('input, textarea, select')))
  );
}

/** A key pressed without Cmd, Ctrl, Alt or an IME composition. */
export function isPlainKey(event: KeyboardEvent) {
  return !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing;
}
