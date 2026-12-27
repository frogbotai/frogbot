/** The nearest element around `node` that scrolls up and down, or `undefined` when the page does. */
export function scrollParent(node: HTMLElement): HTMLElement | undefined {
  for (let current = node.parentElement; current; current = current.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(current).overflowY)) return current;
  }

  return undefined;
}
