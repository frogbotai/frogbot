import { type AdminViewServerProps, getFieldByPath } from 'payload';
import { getFromImportMap } from 'payload/shared';
import type { ComponentType } from 'react';

import { TIMELINE_MODES, TIMELINE_ZOOMS, type TimelineMode } from '../../../timeline/core.js';
import { fitRange } from '../../../timeline/fit.js';
import { pickLexicalIndex } from '../../elements/CommandPalette/buildPaletteModel.js';
import { isDateOnly } from '../../fields/formatRecordDate.js';
import { getOptionColors } from '../../fields/optionColor.js';
import { findActiveView, withPageProps } from '../collectionViews.js';
import { CollectionViewShell } from '../CollectionViewShell.js';
import { canUpdateField } from '../fieldPermissions.js';
import { getCollapsedKey } from '../groups/keys.js';
import {
  groupByPath,
  resolveGroupBy,
  resolveGroupField,
  resolveGroups,
} from '../groups/resolve.js';
import { buildViewColumns } from '../viewColumns.js';
import { pickModes, resolveViewMode } from '../viewModes.js';
import { RememberRange } from '../viewPreference.client.js';
import { isQueryError, resolveViewSetup } from '../viewSetup.js';
import { resolveWeekStart } from '../weekStart.js';
import { getTimelineBandState, type TimelinePreferenceValue } from './bands.js';
import { fitTimeline, planTimelineFit } from './fit.js';
import { type TimelineRow, TimelineViewClient } from './TimelineView.client.js';

export async function TimelineView(input: AdminViewServerProps) {
  const props = await withPageProps(input);
  const { clientConfig, collectionConfig, collectionSlug, importMap, initPageResult } = props;

  if (!collectionConfig || !collectionSlug) return null;
  const active = await findActiveView(props, 'timeline');
  if (!active) return props.server.notFound();

  const { view: timeline, views } = active;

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

  const chosenMode = resolveViewMode({
    defaultMode: defaultMode === 'auto' ? undefined : defaultMode,
    modes,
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

  const today = new Date().toISOString().slice(0, 10);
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
          today,
        }).catch((error: unknown) => {
          if (!isQueryError(error)) throw error;

          return fitRange({ items: [], mode: fitMode, modes, today });
        })
      : undefined;

  const mode = plan.mode && fitted ? fitted.mode : chosenMode;
  const date = plan.date && fitted ? fitted.date : queryDate || preferenceValue?.date || today;

  const groupBy = groupByPath(
    resolveGroupBy({ configuredGroupBy: timeline.groupBy, query: setup.query }),
  );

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
  const { columnState } = buildViewColumns({
    clientConfig,
    collectionConfig,
    defaultFields: timeline.defaultFields,
    initPageResult,
    query: setup.query,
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
      <RememberRange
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
