import type { CalendarMode } from 'frogbot';

/** The header buttons' labels in the admin language, for the calendar and timeline headers. */
export function getModeLabels(
  t: (key: string) => string,
): Record<CalendarMode | 'fit' | 'quarter', string> {
  return {
    day: t('frogbot:modeDay'),
    fit: t('frogbot:fitToTasks'),
    month: t('frogbot:modeMonth'),
    quarter: t('frogbot:modeQuarter'),
    week: t('frogbot:modeWeek'),
  };
}

/**
 * The configured modes a view can use: the `known` ones, once each, in order, or `fallback` when
 * none are, so a malformed `modes` that only warned in production still opens a working view.
 */
export function pickModes<TMode extends string>(
  configured: unknown,
  fallback: readonly TMode[],
  known: readonly TMode[] = fallback,
): TMode[] {
  const valid = Array.isArray(configured)
    ? configured.filter((mode): mode is TMode => known.includes(mode as TMode))
    : [];

  return valid.length ? [...new Set(valid)] : [...fallback];
}

/**
 * The mode a calendar or timeline opens in: the URL's, then the person's last, then the view's
 * default, then its first.
 */
export function resolveViewMode<TMode extends string>({
  defaultMode,
  modes,
  preferenceMode,
  queryMode,
}: {
  defaultMode?: TMode;
  /** The modes the view offers, at least one. */
  modes: TMode[];
  preferenceMode?: string;
  queryMode?: string;
}): TMode {
  return (
    modes.find((mode) => mode === queryMode) ??
    modes.find((mode) => mode === preferenceMode) ??
    modes.find((mode) => mode === defaultMode) ??
    modes[0]
  );
}
