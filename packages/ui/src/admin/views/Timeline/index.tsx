import { getColumns, renderTable } from '@payloadcms/ui/rsc';
import { type AdminViewServerProps, getFieldByPath } from 'payload';
import { getFromImportMap } from 'payload/shared';
import type { ComponentType } from 'react';

import { TIMELINE_MODES, TIMELINE_ZOOMS, type TimelineMode } from '../../../timeline/core.js';
import { pickLexicalIndex } from '../../elements/CommandPalette/buildPaletteModel.js';
import { getOptionColors } from '../../fields/optionColor.js';
import { resolveBoardGroupBy } from '../Board/data.js';
import { CalendarPreference } from '../Calendar/CalendarPreference.client.js';
import {
  isDateOnly,
  pickModes,
  resolveCalendarDate,
  resolveCalendarMode,
} from '../Calendar/data.js';
import { getActiveViewSlug, resolveCollectionViews, withPageProps } from '../collectionViews.js';
import { CollectionViewShell } from '../CollectionViewShell.js';
import { canUpdateField } from '../fieldPermissions.js';
import { getCollapsedKey } from '../groups/keys.js';
import { resolveGroupField, resolveGroups } from '../groups/resolve.js';
import { resolveViewColumnPreferences, type ViewColumnsSource } from '../preferences.js';
import { isQueryError, resolveViewSetup } from '../viewSetup.js';
import { resolveWeekStart } from '../weekStart.js';
import { getTimelineBandState, type TimelinePreferenceValue } from './bands.js';
import { fitTimeline, fitTimelineFallback, planTimelineFit } from './fit.js';
import { type TimelineRow, TimelineViewClient } from './TimelineView.client.js';

export async function TimelineView(input: AdminViewServerProps) {
  const props = await withPageProps(input);
  const { clientConfig, collectionConfig, collectionSlug, importMap, initPageResult, payload } =
    props;

  if (!collectionConfig || !collectionSlug) return null;
  const { runtime, views } = await resolveCollectionViews(props);
  const activeSlug = getActiveViewSlug(props) ?? runtime[0]?.slug;
  const timeline = runtime.find(
    ({ slug }) => slug === activeSlug && views.some((item) => item.slug === slug),
  );

  if (!timeline || timeline.type !== 'timeline') return props.server.notFound();

  const { req } = initPageResult;
  const setup = await resolveViewSetup({
    collectionSlug,
    query: req.query ?? {},
    req,
    viewSlug: timeline.slug,
  });

  const urlQuery = (req.query ?? {}) as { date?: unknown; mode?: unknown };
  const queryMode = typeof urlQuery.mode === 'string' ? urlQuery.mode : undefined;
  const queryDate = typeof urlQuery.date === 'string' ? urlQuery.date : undefined;
  const preferenceValue = setup.preference as TimelinePreferenceValue | undefined;
  const modes = pickModes(timeline.modes, TIMELINE_MODES, TIMELINE_ZOOMS);
  const defaultMode = timeline.defaultMode ?? 'auto';
  const fieldAt = (path: string | undefined) =>
    path ? getFieldByPath({ fields: collectionConfig.flattenedFields, path })?.field : undefined;

  const dateOnly = {
    end: isDateOnly(fieldAt(timeline.end)),
    start: isDateOnly(fieldAt(timeline.start)),
  };

  const startField = fieldAt(timeline.start);

  const chosenMode = resolveCalendarMode({
    configuredModes: modes,
    defaultMode: defaultMode === 'auto' ? undefined : defaultMode,
    preferenceMode: preferenceValue?.mode,
    queryMode,
  });

  const plan = planTimelineFit({
    defaultMode,
    modes,
    preferenceDate: preferenceValue?.date,
    preferenceMode: preferenceValue?.mode,
    queryDate,
    queryMode,
  });

  const fitMode = plan.mode ? undefined : chosenMode;
  const fitted =
    plan.date || plan.mode
      ? await fitTimeline({
          collectionSlug,
          dateOnly,
          end: timeline.end,
          filter: timeline.filter,
          mode: fitMode,
          modes,
          req,
          start: timeline.start,
        }).catch((error: unknown) => {
          if (!isQueryError(error)) throw error;

          return fitTimelineFallback({ mode: fitMode, modes });
        })
      : undefined;

  const mode = plan.mode && fitted ? fitted.mode : chosenMode;
  const date =
    plan.date && fitted
      ? fitted.date
      : resolveCalendarDate({
          preferenceDate: preferenceValue?.date,
          queryDate,
          today: new Date().toISOString().slice(0, 10),
        });

  const query = setup.query as { groupBy?: unknown };
  const groupBy =
    resolveBoardGroupBy({
      configuredGroupBy: timeline.groupBy,
      hasQueryGroupBy: Object.prototype.hasOwnProperty.call(query, 'groupBy'),
      queryGroupBy: typeof query.groupBy === 'string' ? query.groupBy : undefined,
    }).replace(/^-/, '') || undefined;

  const groupField = groupBy ? resolveGroupField(collectionConfig.fields, groupBy) : undefined;
  const groups = groupField
    ? await resolveGroups({ collectionSlug, field: groupField, path: groupBy ?? '', req })
    : undefined;

  const bandState = getTimelineBandState(
    preferenceValue,
    groupField && groupBy === timeline.groupBy
      ? (timeline.collapsed ?? []).map((value) => getCollapsedKey(groupField, value))
      : [],
  );

  const permissions = initPageResult.permissions.collections?.[collectionSlug];
  const canUpdate = Boolean(
    permissions?.update &&
    canUpdateField(permissions.fields, timeline.start) &&
    (!timeline.end || canUpdateField(permissions.fields, timeline.end)),
  );

  const Bar = timeline.components?.Bar
    ? getFromImportMap<ComponentType<{ row: TimelineRow }>>({
        importMap,
        PayloadComponent: timeline.components.Bar,
        schemaPath: '',
      })
    : undefined;

  const colorField = fieldAt(timeline.color);
  const queryColumns = (setup.query as { columns?: unknown }).columns;
  const columns = getColumns({
    clientConfig,
    collectionConfig: clientConfig.collections.find(({ slug }) => slug === collectionSlug),
    collectionSlug,
    columns: resolveViewColumnPreferences({
      defaultFields: timeline.defaultFields,
      queryColumns:
        typeof queryColumns === 'string' || Array.isArray(queryColumns)
          ? (queryColumns as ViewColumnsSource)
          : undefined,
      useAsTitle: collectionConfig.admin.useAsTitle,
    }),
    i18n: req.i18n,
    permissions: initPageResult.permissions,
  });

  const { columnState } = renderTable({
    clientCollectionConfig: clientConfig.collections.find(({ slug }) => slug === collectionSlug),
    collectionConfig,
    columns,
    enableRowSelections: false,
    fieldPermissions: permissions?.fields,
    i18n: req.i18n,
    orderableFieldName: '',
    payload,
    req,
    useAsTitle: collectionConfig.admin.useAsTitle,
  });

  return (
    <CollectionViewShell
      {...props}
      columnState={columnState}
      enableSort={false}
      showEmptyState={false}
      preference={setup.preference}
      preferenceKey={setup.preferenceKey}
      query={{ ...setup.query, date, mode }}
      view={timeline}
      views={views}
    >
      <CalendarPreference
        collectionSlug={collectionSlug}
        date={queryDate === undefined ? undefined : date}
        mode={modes.includes(queryMode as TimelineMode) ? mode : undefined}
        viewSlug={timeline.slug}
      />
      <TimelineViewClient
        Bar={Bar}
        bandWidth={bandState.bandWidth}
        collapsed={bandState.collapsed}
        canCreate={Boolean(permissions?.create)}
        canGroup={Boolean(
          groupBy && permissions?.update && canUpdateField(permissions.fields, groupBy),
        )}
        canUpdate={canUpdate}
        collectionSlug={collectionSlug}
        color={timeline.color}
        date={date}
        dateFitted={Boolean(plan.date && fitted)}
        dateOnly={dateOnly}
        end={timeline.end}
        filter={timeline.filter}
        groupBy={groupField ? groupBy : undefined}
        groupMany={Boolean(groupField && 'hasMany' in groupField && groupField.hasMany)}
        groups={groups}
        noValueLabel={req.i18n.t('general:noValue')}
        optionColors={colorField ? getOptionColors(colorField) : undefined}
        mode={mode}
        modes={modes}
        searchIndex={pickLexicalIndex(collectionConfig)}
        sort={
          Array.isArray(timeline.defaultSort)
            ? timeline.defaultSort.join(',')
            : timeline.defaultSort
        }
        start={timeline.start}
        startRequired={Boolean(startField && 'required' in startField && startField.required)}
        unscheduledShown={preferenceValue?.unscheduledShown === true}
        viewSlug={timeline.slug}
        weekStartsOn={resolveWeekStart(req)}
      />
    </CollectionViewShell>
  );
}
