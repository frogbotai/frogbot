import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';

import type { TimelineDateOnly, TimelineItem, TimelineMode } from './core.js';
import type { TimelineCreateRange } from './create.js';
import type { UseTimelineProps } from './useTimeline.js';
import type { TimelineDropTarget } from './useTimelineDrop.js';

/** One horizontal band of the timeline: a group, or the whole timeline when there is no grouping. */
export type TimelineBand = {
  key: string;
  label?: ReactNode;
  /** The band's name as text, for its collapse button. @default the label when it is text, else the key */
  name?: string;
};

export type TimelineProps<T extends TimelineItem> = Omit<UseTimelineProps<T>, 'scroller'> & {
  /** At the right of the header, after the mode buttons, such as the Unscheduled button. */
  actions?: ReactNode;
  /** Beside the tracks on the right, which narrow to make room, such as the Unscheduled tray. */
  aside?: ReactNode;
  /** Bands from top to bottom. Leave it out for one unlabeled band. */
  bands?: TimelineBand[];
  /** The band column's width in px, 160 to 480. @default 200 */
  bandWidth?: number;
  /** Keys of the bands folded to a 32px strip of their bars' days. */
  collapsed?: string[];
  /** Extra class names for a bar, such as a done or selected state. */
  barClassName?: (item: T) => string | undefined;
  /** Whether a bar's record is the one open, for screen readers (`aria-current`). */
  isCurrent?: (item: T) => boolean;
  /** Whether bars can be resized. Turn it off when there is no end date to save. */
  canResize?: boolean;
  /** A phone's shorter track: one week at day instead of three (314). */
  compact?: boolean;
  /**
   * The pointer of a drag from outside the timeline, such as a tray row. The track under it shows
   * the mode's create length from that day, and `onDropTarget` hears where a drop would land.
   */
  dropping?: { x: number; y: number };
  /** The band and dates a drop would save now, or undefined off the tracks. */
  onDropTarget?: (target: TimelineDropTarget | undefined) => void;
  /** The first visible day, as a `yyyy-MM-dd` key or an ISO string; the mode decides how far the track runs. */
  date: string;
  /** Which of the items' dates are date-only values, read on their UTC day. */
  dateOnly?: TimelineDateOnly;
  /** The band an item belongs to, by key. Items in no listed band are not shown. */
  getBand?: (item: T) => string;
  /**
   * A bar's title as text, measured to decide whether it fits inside the bar or goes beside it
   * with room kept in its row. Without it, titles stay inside and truncate.
   */
  getLabel?: (item: T) => string;
  /** Whether an item is done: a short chip shows a check instead of its title. */
  isDone?: (item: T) => boolean;
  /** Draws skeleton bars in every band while the first records load. */
  loading?: boolean;
  /** The locale for the header's dates. @default 'en-US' */
  locale?: string;
  /**
   * Called with a new record's dates and band when empty track space is clicked, which gives the
   * mode's default length, or dragged across. Without it, the track creates nothing.
   */
  onCreate?: (range: TimelineCreateRange, band: string) => void;
  /**
   * Stops the track creating and shows no create cue, such as while the record panel is open,
   * when a click on the track should only close it. A press made while paused never creates.
   */
  createPaused?: boolean;
  /** A create whose form is open, drawn as a dashed outline until it's saved or cancelled. */
  placeholder?: { band: string; range: TimelineCreateRange };
  /** Called with the new first visible day when the header's arrows or Today move the range. */
  onNavigate?: (date: string) => void;
  /** Shows a Fit button beside Today, which should fit the zoom and range to the work. */
  onFit?: () => void;
  /**
   * Called with the band column's new width when a drag on its right edge ends, or with
   * `undefined` on a double-click, which resets it. Without it, the column can't be resized.
   */
  onBandWidth?: (width: number | undefined) => void;
  /** Called when a band's chevron is pressed. Without it, bands can't be folded. */
  onToggleBand?: (key: string, collapsed: boolean) => void;
  /** Called when a bar is clicked, or focused and Enter pressed, without a drag. */
  onOpen?: (item: T, event: MouseEvent | KeyboardEvent) => void;
  /** Called with the mode a header button picks, and the first visible day that keeps the middle day in view. */
  onSetMode?: (mode: TimelineMode, date: string) => void;
  /** Stacks each band's bars in the order of `items`, such as a configured sort, not by start. */
  ordered?: boolean;
  /** Drawn at the right end inside a bar when the title leaves 64px or more, such as an assignee. */
  renderAside?: (item: T) => ReactNode;
  renderBar: (item: T) => ReactNode;
  /** The card shown on hover or keyboard focus, such as the full title, dates and fields. */
  renderHover?: (item: T) => ReactNode;
  /** Over the tracks, which stay usable around it, such as an empty-range card. */
  overlay?: ReactNode;
  /** A light row after the bands for a timeline with no records yet, such as `No tasks yet · New`. */
  empty?: ReactNode;
  /** Dims the bars on screen while newer ones load. */
  refreshing?: boolean;
  /** The zoom level shown. */
  mode: TimelineMode;
  /** Translated labels for the header's buttons. @default 'Day', 'Week', 'Month', 'Quarter', 'Fit to tasks' */
  modeLabels?: Partial<Record<TimelineMode | 'fit', string>>;
  /** The mode buttons, in order. @default ['day', 'week', 'month'] */
  modes?: TimelineMode[];
  /** Between the header and the tracks, such as a progress bar or an error banner. */
  status?: ReactNode;
  /** The first day of the week, 0 for Sunday: where week ranges start and which days are the weekend. @default 0 */
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
};
