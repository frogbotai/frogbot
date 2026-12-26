'use client';

import { getToolName } from 'ai';
import { use } from 'react';

import { isRecord } from '../lib/isRecord.js';
import { FilePart } from './file-part.js';
import { fileMediaType } from './panel/file-viewers.js';
import { useToolActions } from './tool-actions.js';
import {
  ToolCard,
  ToolCardLineContext,
  toolCardStatus,
  useToolApprovalFooter,
} from './tool-card.js';
import { toolErrorLine } from './tool-error.js';
import type { ToolPartValue, ToolRendererProps } from './tool-registry.js';

type SavedImage = { url: string; filename?: string; mediaType: string };

function savedImage(value: unknown): SavedImage | undefined {
  if (!isRecord(value) || typeof value.url !== 'string' || !value.url) return undefined;

  const filename = typeof value.filename === 'string' ? value.filename : undefined;
  const declared = typeof value.mimeType === 'string' ? value.mimeType : undefined;

  return {
    url: value.url,
    filename,
    mediaType: fileMediaType({ mediaType: declared ?? '', name: filename ?? '' }),
  };
}

/** The saved files in a tool's result: the result itself, or each entry of its `files`. */
export function savedImages(output: unknown): SavedImage[] {
  if (!isRecord(output)) return [];
  if (Array.isArray(output.files)) return output.files.flatMap((file) => savedImage(file) ?? []);

  const one = savedImage(output);

  return one ? [one] : [];
}

function note(part: ToolPartValue) {
  if (part.state === 'output-error') return toolErrorLine(part.errorText);
  if (part.state === 'output-denied') return part.approval.reason || 'Denied';

  return undefined;
}

/**
 * The card for a call that saves images, such as a design render or exported assets: the tool's
 * label, then each saved file drawn as an attached image is. Reads `{ url, filename, mimeType }`
 * or `{ files: [...] }` of those. It never opens the side panel.
 */
export function SavedImageToolRender({ part }: ToolRendererProps) {
  const actions = useToolActions();
  const line = use(ToolCardLineContext);
  const footer = useToolApprovalFooter(part);
  const images = part.state === 'output-available' ? savedImages(part.output) : [];
  const failed = note(part);
  const count = images.length > 1 ? `${images.length} files` : (images[0]?.filename ?? undefined);

  return (
    <ToolCard
      data-part="tool"
      className="fb-saved-image-card"
      defaultOpen={!line}
      icon="image"
      status={toolCardStatus(part, actions?.aborted)}
      title={actions?.toolLabels?.[getToolName(part)] ?? 'Saved image'}
      subtitle={failed ?? count}
      footer={footer}
    >
      {images.length > 0 && (
        <div className="fb-saved-image-card__files">
          {images.map((image) => (
            <FilePart
              key={image.url}
              part={{
                type: 'file',
                url: image.url,
                filename: image.filename,
                mediaType: image.mediaType,
              }}
            />
          ))}
        </div>
      )}
    </ToolCard>
  );
}
