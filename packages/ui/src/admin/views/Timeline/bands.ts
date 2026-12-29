import { clampBandWidth } from '../../../timeline/bandWidth.js';

/** What a timeline remembers per user and view: its date and zoom, folded bands and band column width. */
export type TimelinePreferenceValue = {
  bandWidth?: number;
  collapsed?: string[];
  date?: string;
  mode?: string;
  /** The Unscheduled tray already opened itself once, so it never does again. */
  unscheduledShown?: boolean;
};

/**
 * The folded bands and band column width: the person's own choice once they've made one, else the
 * view's `collapsed` band keys and the default width. Anything malformed is dropped.
 */
export function getTimelineBandState(
  value: TimelinePreferenceValue | undefined,
  defaultCollapsed: string[] = [],
): { bandWidth?: number; collapsed: string[] } {
  const collapsed = Array.isArray(value?.collapsed)
    ? value.collapsed.filter((key): key is string => typeof key === 'string')
    : defaultCollapsed;

  const width = value?.bandWidth;

  return {
    ...(typeof width === 'number' && Number.isFinite(width)
      ? { bandWidth: clampBandWidth(width) }
      : {}),
    collapsed,
  };
}
