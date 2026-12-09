import { formatEventTime } from '../../../calendar/core/locale.js';
import type { CalendarEventLayout } from '../../../calendar/EventChip.js';

/**
 * The time a chip shows in the viewer's clock: the start on month lines and compact chips, `↦`
 * marks on a piece that crosses midnight, and the range otherwise.
 */
export function timeLabelFor(
  event: { end?: string; start: string },
  layout: CalendarEventLayout | undefined,
  options: { locale: string; timeZone: string },
): string {
  const start = formatEventTime(event.start, undefined, options);

  if (layout?.variant === 'line') return start;

  const grid = layout?.variant === 'grid' ? layout : undefined;

  if (grid?.startsBefore && grid.endsAfter) return '↦';

  if (grid?.startsBefore && event.end) return `↦ ${formatEventTime(event.end, undefined, options)}`;

  if (grid?.endsAfter) return `${start} ↦`;

  if (grid?.density === 'compact') return start;

  return formatEventTime(event.start, event.end, options);
}
