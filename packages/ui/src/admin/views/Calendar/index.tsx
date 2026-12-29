import { type AdminViewServerProps, getFieldByPath } from 'payload';
import { getFromImportMap, transformColumnsToSearchParams } from 'payload/shared';
import type { ComponentType } from 'react';

import { pickLexicalIndex } from '../../elements/CommandPalette/buildPaletteModel.js';
import { isDateOnly } from '../../fields/formatRecordDate.js';
import { getOptionColors } from '../../fields/optionColor.js';
import { findActiveView, withPageProps } from '../collectionViews.js';
import { CollectionViewShell } from '../CollectionViewShell.js';
import { canUpdateField } from '../fieldPermissions.js';
import { buildViewColumns } from '../viewColumns.js';
import { pickModes, resolveViewMode } from '../viewModes.js';
import { RememberRange } from '../viewPreference.client.js';
import { resolveViewSetup } from '../viewSetup.js';
import { resolveWeekStart } from '../weekStart.js';
import type { CalendarEventProps } from './CalendarEvent.client.js';
import { CalendarViewClient } from './CalendarView.client.js';
import { CALENDAR_MODES, type CalendarPreferenceValue, sanitizeCalendarHours } from './data.js';

export async function CalendarView(input: AdminViewServerProps) {
  const props = await withPageProps(input);
  const { clientConfig, collectionConfig, collectionSlug, importMap, initPageResult } = props;

  if (!collectionConfig || !collectionSlug) return null;
  const active = await findActiveView(props, 'calendar');
  if (!active) return props.server.notFound();

  const { view: calendar, views } = active;

  const setup = await resolveViewSetup({
    collectionSlug,
    query: initPageResult.req.query ?? {},
    req: initPageResult.req,
    viewSlug: calendar.slug,
  });

  const urlQuery = (initPageResult.req.query ?? {}) as { date?: unknown; mode?: unknown };
  const queryMode = typeof urlQuery.mode === 'string' ? urlQuery.mode : undefined;
  const queryDate = typeof urlQuery.date === 'string' ? urlQuery.date : undefined;
  const preferenceValue = setup.preference as CalendarPreferenceValue | undefined;
  const modes = pickModes(calendar.modes, CALENDAR_MODES);
  const mode = resolveViewMode({
    defaultMode: calendar.defaultMode,
    modes,
    preferenceMode: preferenceValue?.mode,
    queryMode,
  });

  const date = queryDate || new Date().toISOString();
  const hours = sanitizeCalendarHours(
    `[frogbot] Collection "${collectionSlug}" calendar view "${calendar.slug}"`,
    calendar,
  );

  const savedZoom =
    preferenceValue?.zoom?.hourHeight === hours.hourHeight ? preferenceValue.zoom.steps : 0;

  const permissions = initPageResult.permissions.collections?.[collectionSlug];
  const { columns, columnState } = buildViewColumns({
    clientConfig,
    collectionConfig,
    defaultFields: calendar.defaultFields,
    initPageResult,
    query: setup.query,
  });

  const initialQuery = {
    ...setup.query,
    columns: transformColumnsToSearchParams(columns),
    date,
    mode,
  };

  const startField = getFieldByPath({
    fields: collectionConfig.flattenedFields,
    path: calendar.start,
  })?.field;

  const canUpdate = Boolean(
    permissions?.update &&
    canUpdateField(permissions.fields, calendar.start) &&
    (!calendar.end || canUpdateField(permissions.fields, calendar.end)),
  );

  const Event = calendar.components?.Event
    ? getFromImportMap<ComponentType<CalendarEventProps>>({
        importMap,
        PayloadComponent: calendar.components.Event,
        schemaPath: '',
      })
    : undefined;

  const colorField = calendar.color
    ? getFieldByPath({ fields: collectionConfig.flattenedFields, path: calendar.color })?.field
    : undefined;

  const optionColors = colorField ? getOptionColors(colorField) : undefined;

  return (
    <CollectionViewShell
      {...props}
      columnState={columnState}
      enableSort={false}
      query={initialQuery}
      showEmptyState={false}
      preference={setup.preference}
      preferenceKey={setup.preferenceKey}
      view={calendar}
      views={views}
    >
      <RememberRange
        collectionSlug={collectionSlug}
        mode={queryMode === undefined ? undefined : mode}
        viewSlug={calendar.slug}
      />
      <CalendarViewClient
        Event={Event}
        allDayExpanded={preferenceValue?.allDayExpanded}
        canCreate={Boolean(permissions?.create)}
        canUpdate={canUpdate}
        collectionSlug={collectionSlug}
        color={calendar.color}
        date={date}
        dateOnly={isDateOnly(startField)}
        endDateOnly={
          calendar.end
            ? isDateOnly(
                getFieldByPath({ fields: collectionConfig.flattenedFields, path: calendar.end })
                  ?.field,
              )
            : false
        }
        filter={calendar.filter}
        hourHeight={hours.hourHeight}
        mode={mode}
        modes={modes}
        optionColors={optionColors}
        searchIndex={pickLexicalIndex(collectionConfig)}
        defaultDuration={calendar.defaultDuration}
        snap={calendar.snap}
        start={calendar.start}
        startRequired={Boolean(startField && 'required' in startField && startField.required)}
        end={calendar.end}
        viewSlug={calendar.slug}
        weekStartsOn={resolveWeekStart(initPageResult.req)}
        workHours={hours.workHours}
        zoom={savedZoom}
      />
    </CollectionViewShell>
  );
}
