'use client';

import { getToolName } from 'ai';
import { useId, useLayoutEffect, useRef, useState } from 'react';

import { StatusBadge, type StatusTone } from '../components/status-badge.js';
import type { RecordChange, RecordChangeField } from './record-changes.js';
import { useRecordLink } from './source-part.js';
import { useToolActions } from './tool-actions.js';
import { ToolCard, toolCardStatus, useToolApprovalFooter } from './tool-card.js';
import type { ToolPartValue } from './tool-registry.js';

const STATUS_LABEL: Record<RecordChange['status'], string> = {
  saved: 'Saved',
  draft: 'Draft saved',
  unchanged: 'Unchanged',
  failed: 'Failed',
};

const STATUS_TONE: Record<RecordChange['status'], StatusTone> = {
  saved: 'success',
  draft: 'info',
  unchanged: 'neutral',
  failed: 'danger',
};

const COUNT_ORDER: readonly RecordChange['status'][] = ['saved', 'draft', 'unchanged', 'failed'];

/** "1 saved · 2 draft · 1 failed": each status the call's records have, in a fixed order. */
export function changeCounts(changes: readonly RecordChange[]): string {
  return COUNT_ORDER.flatMap((status) => {
    const count = changes.filter((change) => change.status === status).length;

    return count > 0 ? [`${count} ${status}`] : [];
  }).join(' · ');
}

function ClippedValue({ as: Value, value }: { as: 'del' | 'ins'; value: string }) {
  const ref = useRef<HTMLModElement>(null);
  const id = useId();
  const [clipped, setClipped] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;

    if (!element || expanded) return;

    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1);

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(measure);

    observer.observe(element);

    return () => observer.disconnect();
  }, [expanded, value]);

  return (
    <>
      <Value
        ref={ref}
        id={id}
        dir="auto"
        className={`fb-record-change__value${expanded ? '' : ' fb-record-change__value--clipped'}`}
      >
        {value}
      </Value>
      {(clipped || expanded) && (
        <button
          type="button"
          className="fb-record-change__more fb-slide-none"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : 'Show all'}
        </button>
      )}
    </>
  );
}

function FieldRow({ field }: { field: RecordChangeField }) {
  const hidden = field.denied || (!('before' in field) && !('after' in field));

  return (
    <tr>
      <th scope="row" className="fb-record-change__label">
        {field.label}
      </th>
      {hidden ? (
        <td colSpan={2} className="fb-record-change__note">
          Can&apos;t view
        </td>
      ) : (
        <>
          <td className="fb-record-change__before">
            {field.before ? <ClippedValue as="del" value={field.before} /> : null}
          </td>
          <td className="fb-record-change__after">
            {field.after ? <ClippedValue as="ins" value={field.after} /> : null}
          </td>
        </>
      )}
    </tr>
  );
}

function RecordHeading({ change }: { change: RecordChange }) {
  const record = change.unavailable ? undefined : { collection: change.collection, id: change.id };
  const { href, open, onClick } = useRecordLink(record, change.title);

  if (href) {
    return (
      <a
        className="fb-record-change__title fb-record-change__title--link"
        href={href}
        onClick={onClick}
      >
        {change.title}
      </a>
    );
  }

  if (open) {
    return (
      <button
        type="button"
        className="fb-record-change__title fb-record-change__title--link fb-slide-none"
        onClick={() => void open()}
      >
        {change.title}
      </button>
    );
  }

  return <span className="fb-record-change__title">{change.title}</span>;
}

function RecordGroup({ change }: { change: RecordChange }) {
  const headingId = useId();

  return (
    <section className="fb-record-change" data-status={change.status} aria-labelledby={headingId}>
      <h4 id={headingId} className="fb-record-change__heading">
        <RecordHeading change={change} />
        <StatusBadge tone={STATUS_TONE[change.status]}>{STATUS_LABEL[change.status]}</StatusBadge>
      </h4>
      {change.unavailable ? (
        <p className="fb-record-change__note">No longer available</p>
      ) : change.status === 'failed' ? (
        change.message && <p className="fb-record-change__message">{change.message}</p>
      ) : (
        change.fields.length > 0 && (
          <table className="fb-record-change__table">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Before</th>
                <th scope="col">After</th>
              </tr>
            </thead>
            <tbody>
              {change.fields.map((field) => (
                <FieldRow key={field.path} field={field} />
              ))}
            </tbody>
          </table>
        )
      )}
    </section>
  );
}

/**
 * A finished tool call that changed records: the tool card, with the counts as its subtitle and,
 * once opened, one group per record with each changed field's value before and after.
 */
export function RecordChangeCard({
  changes,
  part,
}: {
  changes: readonly RecordChange[];
  part: ToolPartValue;
}) {
  const actions = useToolActions();
  const footer = useToolApprovalFooter(part);
  const name = getToolName(part);

  return (
    <ToolCard
      data-part="tool"
      data-state={part.state}
      icon="wrench"
      status={toolCardStatus(part, actions?.aborted)}
      title={actions?.toolLabels?.[name] ?? name}
      subtitle={changeCounts(changes)}
      footer={footer}
    >
      <div className="fb-record-change-list">
        {changes.map((change) => (
          <RecordGroup key={`${change.collection}:${change.id}`} change={change} />
        ))}
      </div>
    </ToolCard>
  );
}
