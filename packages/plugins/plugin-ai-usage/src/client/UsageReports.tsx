'use client';

import './styles.css';

import { useConfig, usePreferences, useTranslation } from '@frogbotai/ui/admin';
import { formatMoney } from 'frogbot/fields';
import { useEffect, useState } from 'react';

import type { UsageReport, UsageReportGroup, UsageReportRow } from '../index.js';

type DateRange = { from: string; to: string; label: string };

type SortField = keyof Pick<
  UsageReportRow,
  | 'label'
  | 'requestCount'
  | 'totalTokens'
  | 'inputTokens'
  | 'outputTokens'
  | 'cachedInputTokens'
  | 'reasoningTokens'
  | 'costUSD'
>;

type Group = Extract<UsageReportGroup, 'model' | 'user'>;

type UsagePreference = {
  ascending?: boolean;
  custom?: { from: string; to: string };
  days?: number;
  groupBy?: Group;
  sortField?: SortField;
};

const PREFERENCE_KEY = 'frogbot:usage-reports';

const sortFields: readonly SortField[] = [
  'label',
  'requestCount',
  'totalTokens',
  'inputTokens',
  'outputTokens',
  'cachedInputTokens',
  'reasoningTokens',
  'costUSD',
];

const presets = [
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
  { label: 'Last 90 days', days: 90 },
];

function rangeForDays(days: number, label: string): DateRange {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - days);

  return { from: from.toISOString(), to: to.toISOString(), label };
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

const defaultSort = (group: Group): SortField => (group === 'model' ? 'totalTokens' : 'costUSD');

const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function savedRange(saved: UsagePreference): DateRange | undefined {
  const preset = presets.find(({ days }) => days === saved.days);

  if (preset) return rangeForDays(preset.days, preset.label);
  if (
    isDate(saved.custom?.from) &&
    isDate(saved.custom.to) &&
    saved.custom.from <= saved.custom.to
  ) {
    return customRange(saved.custom.from, saved.custom.to);
  }

  return undefined;
}

function formatTokens(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;

  return value.toLocaleString();
}

export function UsageReports() {
  const { config } = useConfig();
  const { i18n } = useTranslation();
  const { getPreference, setPreference } = usePreferences();
  const [ready, setReady] = useState(false);
  const [groupBy, setGroupBy] = useState<Group>('model');
  const [range, setRange] = useState<DateRange>(() => rangeForDays(30, 'Last 30 days'));
  const [saved, setSaved] = useState<UsagePreference>({ days: 30 });
  const [showCustom, setShowCustom] = useState(false);
  const [customFrom, setCustomFrom] = useState(dateInput(range.from));
  const [customTo, setCustomTo] = useState(dateInput(range.to));
  const [report, setReport] = useState<UsageReport>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [sortField, setSortField] = useState<SortField>(defaultSort(groupBy));
  const [ascending, setAscending] = useState(false);

  useEffect(() => {
    let current = true;

    void getPreference<UsagePreference>(PREFERENCE_KEY)
      .catch(() => undefined)
      .then((value) => {
        if (!current) return;

        const group = value?.groupBy === 'user' ? 'user' : 'model';
        const restored = value ? savedRange(value) : undefined;

        setGroupBy(group);

        setSortField(
          value?.sortField && sortFields.includes(value.sortField)
            ? value.sortField
            : defaultSort(group),
        );

        setAscending(value?.ascending === true);

        if (restored && value) {
          setRange(restored);
          setCustomFrom(dateInput(restored.from));
          setCustomTo(dateInput(restored.to));
          setSaved(value);
        }

        setReady(true);
      });

    return () => {
      current = false;
    };
  }, [getPreference]);

  const remember = (next: Partial<UsagePreference>) => {
    const value = {
      ascending,
      groupBy,
      sortField,
      ...(saved.custom ? { custom: saved.custom } : { days: saved.days }),
      ...next,
    };

    setSaved(value);
    void setPreference(PREFERENCE_KEY, value);
  };

  useEffect(() => {
    if (!ready) return;

    const controller = new AbortController();
    const params = new URLSearchParams({ groupBy, from: range.from, to: range.to });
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
  }, [config.routes.api, groupBy, range, ready]);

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

  function sort(field: SortField) {
    const next = sortField === field ? !ascending : false;

    setSortField(field);
    setAscending(next);
    remember({ ascending: next, sortField: field });
  }

  return (
    <div className="usage-reports">
      <header className="usage-reports__header">
        <div>
          <h1>Usage Analytics</h1>
          <p>{range.label}</p>
        </div>
        <div className="usage-reports__ranges">
          {presets.map((preset) => (
            <button
              className="fb-slide-none"
              key={preset.days}
              type="button"
              onClick={() => {
                setShowCustom(false);
                setRange(rangeForDays(preset.days, preset.label));
                remember({ custom: undefined, days: preset.days });
              }}
            >
              {preset.label}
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
        <div className="usage-reports__custom">
          <label>
            From
            <input
              type="date"
              value={customFrom}
              onChange={(event) => setCustomFrom(event.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={customTo}
              onChange={(event) => setCustomTo(event.target.value)}
            />
          </label>
          <button
            className="fb-slide-up-1"
            type="button"
            disabled={!customFrom || !customTo || customFrom > customTo}
            onClick={() => {
              setRange(customRange(customFrom, customTo));
              setShowCustom(false);
              remember({ custom: { from: customFrom, to: customTo }, days: undefined });
            }}
          >
            Apply
          </button>
        </div>
      )}
      <nav className="usage-reports__tabs" aria-label="Usage report">
        {(['model', 'user'] as const).map((group) => (
          <button
            className={groupBy === group ? 'active fb-slide-none' : 'fb-slide-none'}
            key={group}
            type="button"
            onClick={() => {
              setGroupBy(group);
              setSortField(defaultSort(group));
              setAscending(false);
              remember({ ascending: false, groupBy: group, sortField: defaultSort(group) });
            }}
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
                        onClick={() => sort(column.field)}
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
