'use client';

import './index.css';

import { DefaultCell, useAuth } from '@payloadcms/ui';
import { aiFieldPaths, type AIKind, isAIFieldInputSet } from 'frogbot/fields';
import type { ClientField, DefaultCellComponentProps } from 'payload';
import type { MouseEvent, ReactNode } from 'react';

import { Button } from '../../../components/button.js';
import { GlowSpinner } from '../../../components/glow-spinner.js';
import { Tooltip } from '../../../components/tooltip.js';
import InvalidStepIcon from '../../../icons/icons/InvalidStepIcon.js';
import RefreshIcon from '../../../icons/icons/RefreshIcon.js';
import SparkleIcon from '../../../icons/icons/SparkleIcon.js';
import { getFieldKind } from '../kind.js';
import { hasOptionColors } from '../optionColor.js';
import { OptionPills } from '../OptionPills/index.client.js';
import {
  getAIError,
  getAIStatus,
  useAIFieldTarget,
  useLatestRecord,
  usePendingWatch,
  useRegenerate,
} from './useAIRecord.js';

function getAIInputs(field: ClientField): string[] {
  const { inputs } = (getFieldKind(field) ?? {}) as Partial<AIKind>;

  return Array.isArray(inputs) ? inputs : [];
}

function getFieldName(field: ClientField): string {
  return 'name' in field ? field.name : '';
}

function stopRowLink(event: MouseEvent, action: () => void): void {
  event.preventDefault();
  event.stopPropagation();

  action();
}

function drawValue(props: DefaultCellComponentProps, value: unknown): ReactNode {
  if (!isAIFieldInputSet(value)) return null;

  if (props.field.type === 'select' && hasOptionColors(props.field)) {
    return <OptionPills {...props} cellData={value} />;
  }

  return <DefaultCell {...props} cellData={value} />;
}

export function AICell(props: DefaultCellComponentProps) {
  const { cellData, collectionSlug, field, rowData, viewType } = props;
  const { permissions } = useAuth();
  const { hasDrafts } = useAIFieldTarget(collectionSlug);

  const name = getFieldName(field);
  const paths = aiFieldPaths(name);
  const isCard = viewType === 'board' || viewType === 'calendar' || viewType === 'gallery';
  const plain = !Object.hasOwn(rowData ?? {}, paths.status);

  const { merge, overridden, record } = useLatestRecord(rowData);
  const status = plain ? null : getAIStatus(record, paths.status);
  const id = rowData?.id as number | string | undefined;

  usePendingWatch({ collectionSlug, id, name, onDoc: merge, pending: status === 'pending' });

  const { busy, regenerate } = useRegenerate({
    collectionSlug,
    draft: hasDrafts && rowData?._status === 'draft',
    id,
    name,
    onDoc: merge,
  });

  const value = overridden ? record?.[name] : cellData;
  const drawn = drawValue(props, value);

  if (plain) return drawn;

  const error = getAIError(record, paths.error);
  const message = error || 'Generation failed';

  if (isCard) {
    if (!drawn && status !== 'error') return null;

    return (
      <span className={`ai-cell${status === 'pending' ? ' ai-cell--pending' : ''}`}>
        {drawn}
        {status === 'error' && (
          <InvalidStepIcon aria-label={message} className="ai-cell__warning" role="img" size={14} />
        )}
      </span>
    );
  }

  const canUpdate = Boolean(permissions?.collections?.[collectionSlug]?.update);

  if (status === null) {
    const inputsSet = getAIInputs(field).some((input) => isAIFieldInputSet(record?.[input]));

    if (!inputsSet || !canUpdate) return drawn;

    return (
      <span className="ai-cell">
        {drawn}
        <Button
          className="ai-cell__generate"
          disabled={busy}
          onClick={(event) => stopRowLink(event, regenerate)}
          size="sm"
          type="button"
          variant="ghost"
        >
          <SparkleIcon aria-hidden size={14} />
          Generate
        </Button>
      </span>
    );
  }

  if (status === 'pending') {
    return (
      <span className="ai-cell ai-cell--pending">
        {drawn}
        <GlowSpinner className="ai-cell__spinner" label="Generating" size={14} />
      </span>
    );
  }

  if (status === 'error') {
    return (
      <span className="ai-cell ai-cell--error">
        {drawn}
        <Tooltip label={message}>
          {canUpdate ? (
            <Button
              aria-label="Retry"
              className="ai-cell__action ai-cell__warning"
              disabled={busy}
              onClick={(event) => stopRowLink(event, regenerate)}
              size="icon"
              type="button"
              variant="ghost"
            >
              <InvalidStepIcon aria-hidden size={14} />
            </Button>
          ) : (
            <span aria-label={message} className="ai-cell__warning" role="img">
              <InvalidStepIcon aria-hidden size={14} />
            </span>
          )}
        </Tooltip>
      </span>
    );
  }

  return (
    <span className="ai-cell">
      {drawn}
      {canUpdate && (
        <Button
          aria-label="Regenerate"
          className="ai-cell__action ai-cell__rerun"
          disabled={busy}
          onClick={(event) => stopRowLink(event, regenerate)}
          size="icon"
          type="button"
          variant="ghost"
        >
          <RefreshIcon aria-hidden size={14} />
        </Button>
      )}
    </span>
  );
}
