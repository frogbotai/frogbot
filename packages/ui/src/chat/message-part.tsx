import {
  isDataUIPart,
  isFileUIPart,
  isReasoningFileUIPart,
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
  type UIDataTypes,
  type UIMessagePart,
  type UITools,
} from 'ai';
import type { ReactNode } from 'react';

import { DataPart, type DataPartValue } from './data-part.js';
import { FilePart } from './file-part.js';
import { FileReferencePart } from './file-reference-part.js';
import { ReasoningPart } from './reasoning-part.js';
import { TextPart } from './text-part.js';
import { ToolPart } from './tool-part.js';

export type MessagePartValue =
  UIMessagePart<UIDataTypes, UITools> | ({ type: string } & Record<string, unknown>);

export interface MessagePartProps {
  fallback?: (part: MessagePartValue) => ReactNode;
  part: MessagePartValue;
  renderData?: (part: DataPartValue) => ReactNode;
  role?: 'user' | 'assistant' | 'system';
}

export function MessagePart({ fallback, part, renderData, role }: MessagePartProps) {
  const known = part as UIMessagePart<UIDataTypes, UITools>;
  if (isTextUIPart(known)) return <TextPart part={known} role={role} />;
  if (isReasoningUIPart(known)) return <ReasoningPart part={known} />;
  if (isToolUIPart(known)) return <ToolPart part={known} />;
  if (
    part.type === 'data-mention' ||
    part.type === 'data-panel-context' ||
    part.type === 'data-record-change'
  ) {
    return null;
  }

  if (isDataUIPart(known)) return <DataPart part={known} render={renderData} />;
  if (isFileUIPart(known) || isReasoningFileUIPart(known)) {
    return <FilePart part={known} variant={role === 'user' ? 'tile' : 'inline'} />;
  }

  if (
    part.type === 'file-reference' &&
    (typeof part.id === 'string' || typeof part.id === 'number')
  ) {
    return (
      <FileReferencePart
        id={part.id}
        filename={typeof part.filename === 'string' ? part.filename : undefined}
        origin={part.origin === 'paste' ? 'paste' : undefined}
        role={role}
      />
    );
  }

  if (known.type === 'source-url' || known.type === 'source-document') return null;

  if (part.type === 'step-start' || part.type === 'custom') return null;

  return fallback ? (
    fallback(part)
  ) : (
    <div data-part="unknown">Unsupported message part: {part.type}</div>
  );
}
