const SKIPPED =
  'svg, img, button[aria-label], [aria-hidden="true"], [role="img"], .empty-cell, .fb-cell-editor, .fb-cell-pencil';

function box(node: Element, cell: HTMLElement): Element {
  let current: Element = node;

  while (
    current !== cell &&
    current.parentElement &&
    getComputedStyle(current).display === 'inline'
  ) {
    current = current.parentElement;
  }

  return current;
}

/**
 * The text a list cell shows, whole: what CSS cuts off with an ellipsis comes through, while
 * icons, icon buttons, placeholders and the cell's own editing controls are left out. Separate
 * boxes with nothing between them, such as a row of option pills, are joined with `, `.
 */
export function cellCopyText(cell: HTMLElement): string {
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  let text = '';
  let lastBox: Element | undefined;

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    const value = node.nodeValue ?? '';

    if (!parent || !value.trim()) {
      text += value;
      continue;
    }

    const skipped = parent.closest(SKIPPED);

    if ((skipped && cell.contains(skipped)) || !parent.checkVisibility()) continue;

    const current = box(parent, cell);

    if (lastBox && current !== lastBox && /[^\s,]$/.test(text) && /^\S/.test(value)) {
      text += ', ';
    }

    text += value;
    lastBox = current;
  }

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Whether a keydown on a focused, non-editing list cell is the platform's copy shortcut, and
 * nothing on the page holds a text selection that native copy should take instead.
 */
export function isCellCopy(event: KeyboardEvent): boolean {
  if (event.key.toLowerCase() !== 'c' || event.altKey || event.shiftKey) return false;
  if (!(event.metaKey || event.ctrlKey)) return false;

  return !window.getSelection()?.toString();
}
