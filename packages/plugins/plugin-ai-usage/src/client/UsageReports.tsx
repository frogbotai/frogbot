'use client';

import './styles.css';

import { useConfig, usePreferences, useTranslation } from '@frogbotai/ui/admin';
import { formatMoney } from 'frogbot/fields';
import { useEffect, useMemo, useState } from 'react';

import type { UsageReport, UsageReportGroup, UsageReportRow } from '../index.js';

type DateRange = { from: string; to: string; label: string };

type Group = Extract<UsageReportGroup, 'model' | 'user'>;

const sortFields = [
  'label',
  'requestCount',
  'totalTokens',
  'inputTokens',
  'outputTokens',
  'cachedInputTokens',
  'reasoningTokens',
  'costUSD',
] as const satisfies readonly (keyof UsageReportRow)[];

type SortField = (typeof sortFields)[number];

type PickedRange = { days: number } | { from: string; to: string };

type UsagePicks = {
  ascending: boolean;
  groupBy: Group;
  range: PickedRange;
  sortField: SortField;
};

const PREFERENCE_KEY = 'frogbot:usage-reports';

const presets = [7, 30, 90];

const defaultPicks: UsagePicks = {
  ascending: false,
  groupBy: 'model',
  range: { days: 30 },
  sortField: 'totalTokens',
};

const presetLabel = (days: number) => `Last ${days} days`;

function rangeForDays(days: number): DateRange {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - days);

  return { from: from.toISOString(), to: to.toISOString(), label: presetLabel(days) };
}

function dateInput(value: string): string {
  return value.slice(0, 10);
}

function customRange(from: string, to: string): DateRange {
  return {
    from: new Date(`${from}T00:00:00.000Z`).toISOString(),
    to: new Date(`${to}T23:59:59.999Z`).toISOString(),
    label: `${from} - ${to}`,
  };
}

function toDateRange(range: PickedRange): DateRange {
  return 'days' in range ? rangeForDays(range.days) : customRange(range.from, range.to);
}

const defaultSort = (group: Group): SortField => (group === 'model' ? 'totalTokens' : 'costUSD');

const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function isPickedRange(range: PickedRange | undefined): range is PickedRange {
  if (!range) return false;
  if ('days' in range) return presets.includes(range.days);

  return isDate(range.from) && isDate(range.to) && range.from <= range.to;
}

function restorePicks(saved: Partial<UsagePicks> | undefined): UsagePicks {
  const groupBy = saved?.groupBy === 'user' ? 'user' : 'model';

  return {
    ascending: saved?.ascending === true,
    groupBy,
    range: isPickedRange(saved?.range) ? saved.range : defaultPicks.range,
    sortField: sortFields.find((field) => field === saved?.sortField) ?? defaultSort(groupBy),
  };
}

function formatTokens(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;

  return value.toLocaleString();
}

type CustomRangeProps = { dates: DateRange; onApply: (from: string, to: string) => void };

function CustomRange({ dates, onApply }: CustomRangeProps) {
  const [from, setFrom] = useState(dateInput(dates.from));
  const [to, setTo] = useState(dateInput(dates.to));

  return (
    <div className="usage-reports__custom">
      <label>
        From
        <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
      <label>
        To
        <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </label>
      <button
        className="fb-slide-up-1"
        type="button"
        disabled={!from || !to || from > to}
        onClick={() => onApply(from, to)}
      >
        Apply
      </button>
    </div>
  );
}

export function UsageReports() {
  const { config } = useConfig();
  const { i18n } = useTranslation();
  const { getPreference, setPreference } = usePreferences();
  const [picks, setPicks] = useState<UsagePicks>();
  const [showCustom, setShowCustom] = useState(false);
  const [report, setReport] = useState<UsageReport>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);

  const ready = picks !== undefined;
  const { ascending, groupBy, range, sortField } = picks ?? defaultPicks;
  const dates = useMemo(() => toDateRange(range), [range]);

  useEffect(() => {
    let current = true;

    void getPreference<Partial<UsagePicks>>(PREFERENCE_KEY)
      .catch(() => undefined)
      .then((saved) => {
        if (current) setPicks((now) => now ?? restorePicks(saved));
      });

    return () => {
      current = false;
    };
  }, [getPreference]);

  function pick(next: Partial<UsagePicks>) {
    const value = { ...(picks ?? defaultPicks), ...next };

    setPicks(value);
    void setPreference(PREFERENCE_KEY, value);
  }

  useEffect(() => {
    if (!ready) return;

    const controller = new AbortController();
    const params = new URLSearchParams({ groupBy, from: dates.from, to: dates.to });
    setLoading(true);
    setError(undefined);

    fetch(`${config.routes.api}/usage/report?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          const problem = (await response.json().catch(() => null)) as { detail?: string } | null;

          throw new Error(problem?.detail ?? `${response.status} ${response.statusText}`);
        }

        setReport((await response.json()) as UsageReport);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Failed to load usage report');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [config.routes.api, groupBy, dates, ready]);

  const rows = [...(report?.rows ?? [])].sort((a, b) => {
    const left = a[sortField];
    const right = b[sortField];
    const result =
      typeof left === 'string' ? left.localeCompare(String(right)) : left - Number(right);

    return ascending ? result : -result;
  });

  const columns: Array<{
    field: SortField;
    label: string;
    value: (row: UsageReportRow) => string;
  }> = [
    { field: 'label', label: groupBy === 'model' ? 'Model' : 'User', value: (row) => row.label },
    { field: 'requestCount', label: 'Requests', value: (row) => row.requestCount.toLocaleString() },
    { field: 'totalTokens', label: 'Total Tokens', value: (row) => formatTokens(row.totalTokens) },
    { field: 'inputTokens', label: 'Input', value: (row) => formatTokens(row.inputTokens) },
    { field: 'outputTokens', label: 'Output', value: (row) => formatTokens(row.outputTokens) },
    {
      field: 'cachedInputTokens',
      label: 'Cached',
      value: (row) => formatTokens(row.cachedInputTokens),
    },
    {
      field: 'reasoningTokens',
      label: 'Reasoning',
      value: (row) => formatTokens(row.reasoningTokens),
    },
    {
      field: 'costUSD',
      label: 'Cost',
      value: (row) => formatMoney({ value: row.costUSD, locale: i18n.language }),
    },
  ];

  return (
    <div className="usage-reports">
      <header className="usage-reports__header">
        <div>
          <h1>Usage Analytics</h1>
          <p>{dates.label}</p>
        </div>
        <div className="usage-reports__ranges">
          {presets.map((days) => (
            <button
              className="fb-slide-none"
              key={days}
              type="button"
              onClick={() => {
                setShowCustom(false);
                pick({ range: { days } });
              }}
            >
              {presetLabel(days)}
            </button>
          ))}
          <button
            className="fb-slide-up-1"
            type="button"
            onClick={() => setShowCustom(!showCustom)}
          >
            Custom
          </button>
        </div>
      </header>
      {showCustom && (
        <CustomRange
          dates={dates}
          onApply={(from, to) => {
            setShowCustom(false);
            pick({ range: { from, to } });
          }}
        />
      )}
      <nav className="usage-reports__tabs" aria-label="Usage report">
        {(['model', 'user'] as const).map((group) => (
          <button
            className={groupBy === group ? 'active fb-slide-none' : 'fb-slide-none'}
            key={group}
            type="button"
            onClick={() =>
              pick({ ascending: false, groupBy: group, sortField: defaultSort(group) })
            }
          >
            {group === 'model' ? 'Models' : 'Users'}
          </button>
        ))}
      </nav>
      <section className="usage-reports__card">
        <div className="usage-reports__totals">
          <span>
            <strong>{report?.totals.requestCount.toLocaleString() ?? '0'}</strong> requests
          </span>
          <span>
            <strong>{formatTokens(report?.totals.totalTokens ?? 0)}</strong> tokens
          </span>
          <span>
            <strong>
              {formatMoney({ value: report?.totals.costUSD ?? 0, locale: i18n.language })}
            </strong>{' '}
            cost
          </span>
        </div>
        {loading && <p className="usage-reports__state">Loading usage...</p>}
        {error && (
          <p className="usage-reports__state usage-reports__error">Failed to load: {error}</p>
        )}
        {!loading && !error && rows.length === 0 && (
          <p className="usage-reports__state">No usage in this date range.</p>
        )}
        {!loading && !error && rows.length > 0 && (
          <div className="usage-reports__table-wrap">
            <table>
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column.field}>
                      <button
                        className="fb-slide-none"
                        type="button"
                        onClick={() =>
                          pick({
                            ascending: sortField === column.field && !ascending,
                            sortField: column.field,
                          })
                        }
                      >
                        {column.label}
                        {sortField === column.field ? (ascending ? ' ▲' : ' ▼') : ''}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    {columns.map((column) => (
                      <td key={column.field}>{column.value(row)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
