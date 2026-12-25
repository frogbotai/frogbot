import type { ComponentType, ReactNode } from 'react';

import { prettyJson } from '../lib/pretty-json.js';
import { useChatProvider } from './provider.js';

export interface DataPartValue {
  data: unknown;
  id?: string;
  type: `data-${string}`;
}

export interface DataRenderer {
  kind: string;
  render: ComponentType<{ part: DataPartValue }>;
}

export function DataPartJson({ part }: { part: DataPartValue }) {
  return (
    <pre data-part="data" data-data-type={part.type.slice(5)} className="fb-data-part">
      {prettyJson(part.data)}
    </pre>
  );
}

export function DataPart({
  part,
  render,
}: {
  part: DataPartValue;
  render?: (part: DataPartValue) => ReactNode;
}) {
  const provider = useChatProvider();
  const kind = part.type.slice(5);
  const Renderer = render
    ? undefined
    : provider?.dataRenderers.find((renderer) => renderer.kind === kind)?.render;

  return (
    <>
      {render ? render(part) : Renderer ? <Renderer part={part} /> : <DataPartJson part={part} />}
    </>
  );
}
