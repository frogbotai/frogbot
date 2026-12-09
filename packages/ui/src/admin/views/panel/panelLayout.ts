/** The width the view keeps beside a pushing panel; below it the panel floats over the view. */
export const PANEL_VIEW_KEEP = 720;

/** The band around `PANEL_VIEW_KEEP` that doesn't switch layouts, so the edge doesn't flicker. */
export const PANEL_LAYOUT_BAND = 100;

/** The width the view always keeps beside the widest panel. */
export const PANEL_VIEW_MIN = 360;

/** How the panel sits beside the view: pushing it narrower, or floating over its right side. */
export type PanelLayout = 'overlay' | 'push';

/**
 * Pushes when the view keeps at least 720 px beside the panel, else overlays. Coming from one
 * layout, it switches only once the room crosses 720 px by half the 100 px band, so resizing at
 * the edge doesn't flicker.
 */
export function panelLayout(viewPx: number, panelPx: number, previous?: PanelLayout): PanelLayout {
  const room = viewPx - panelPx;

  if (!previous) return room >= PANEL_VIEW_KEEP ? 'push' : 'overlay';

  if (previous === 'push') {
    return room < PANEL_VIEW_KEEP - PANEL_LAYOUT_BAND / 2 ? 'overlay' : 'push';
  }

  return room >= PANEL_VIEW_KEEP + PANEL_LAYOUT_BAND / 2 ? 'push' : 'overlay';
}
