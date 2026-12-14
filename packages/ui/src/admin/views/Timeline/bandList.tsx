import { OptionPill } from '../../../components/option-pill.js';
import type { TimelineBand } from '../../../timeline/Timeline.js';
import { getPath, toCellData } from '../cells.js';
import type { ResolvedGroup } from '../groups/resolve.js';

/**
 * The timeline's bands when grouped: the resolved groups, then any value a record holds that no
 * group lists, with the no-value band last. Ungrouped, none.
 */
export function getTimelineBands<Row extends Record<string, unknown>>({
  getBand,
  groupBy,
  groups,
  noValueLabel,
  rows,
}: {
  getBand: (row: Row) => string;
  groupBy?: string;
  groups?: ResolvedGroup[];
  noValueLabel: string;
  rows: Row[];
}): TimelineBand[] | undefined {
  if (!groupBy) return undefined;
  const listed: TimelineBand[] = (groups ?? []).map((group) => ({
    key: group.key,
    label: group.color ? <OptionPill color={group.color}>{group.label}</OptionPill> : group.label,
    name: group.label,
  }));

  const known = new Set(listed.map((band) => band.key));
  const extra: TimelineBand[] = [];

  for (const row of rows) {
    const key = getBand(row);
    if (known.has(key)) continue;
    known.add(key);
    const value = toCellData(getPath(row, groupBy));

    const name = key === '' ? noValueLabel : String(value);

    extra.push({ key, label: name, name });
  }

  return [
    ...listed,
    ...extra.filter(({ key }) => key !== ''),
    ...extra.filter(({ key }) => key === ''),
  ];
}
