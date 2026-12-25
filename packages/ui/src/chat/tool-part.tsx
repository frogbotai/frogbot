import { type DynamicToolUIPart, getToolName, type ToolUIPart, type UITools } from 'ai';
import { use } from 'react';

import { isIconName } from '../icons/registry.js';
import { PanelToolCard } from './panel/tool-panel.js';
import { useChatProvider } from './provider.js';
import { RecordChangeCard } from './record-change-card.js';
import { RecordChangesContext } from './record-changes.js';
import { useToolActions } from './tool-actions.js';
import {
  ToolCard,
  ToolCardIconContext,
  toolCardStatus,
  useToolApprovalFooter,
} from './tool-card.js';
import type { ToolPartValue, ToolRenderer } from './tool-registry.js';
import { resolveToolRenderer } from './tool-registry.js';
import { useWaitingDecisions } from './waiting-decisions.js';

const SUMMARY_KEYS = ['description', 'query', 'url', 'path', 'pattern', 'name'];
const SUMMARY_FIELDS = 3;
const SUMMARY_VALUE_MAX = 48;

function clip(value: string | number | boolean) {
  const flat = String(value).replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);

  return chars.length <= SUMMARY_VALUE_MAX
    ? flat
    : `${chars.slice(0, SUMMARY_VALUE_MAX - 1).join('')}…`;
}

function serialize(value: unknown) {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function deniedReason(approval: { reason?: string } | undefined) {
  return approval?.reason || 'Denied';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrimitive(value: unknown): value is string | number | boolean {
  return (
    (typeof value === 'string' && value.trim() !== '') ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

function humanize(key: string) {
  const words = key
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => (word.length > 1 && word === word.toUpperCase() ? word : word.toLowerCase()));

  const label = words.join(' ');

  return label.charAt(0).toUpperCase() + label.slice(1);
}

function summarize(input: unknown) {
  if (!isRecord(input)) return isPrimitive(input) ? clip(input) : '';

  const lead = SUMMARY_KEYS.find((key) => {
    const value = input[key];

    return typeof value === 'string' && value.trim() !== '';
  });

  const fields = Object.entries(input)
    .flatMap(([key, value]) =>
      key !== lead && isPrimitive(value) ? [`${humanize(key)}: ${clip(value)}`] : [],
    )
    .slice(0, SUMMARY_FIELDS);

  const leadValue = lead === undefined ? undefined : input[lead];

  return [isPrimitive(leadValue) ? clip(leadValue) : undefined, ...fields]
    .filter((value) => value !== undefined)
    .join(' · ');
}

function ToolOutput({ name, output }: { name: string; output: unknown }) {
  if (!isRecord(output) || !Array.isArray(output.content)) {
    return <pre className="fb-tool-part__content">{serialize(output)}</pre>;
  }

  const { content, ...rest } = output;

  return (
    <>
      {(content as unknown[]).map((item, index) => {
        if (isRecord(item) && item.type === 'text' && typeof item.text === 'string') {
          return (
            <pre key={index} className="fb-tool-part__content">
              {item.text}
            </pre>
          );
        }

        if (
          isRecord(item) &&
          item.type === 'image' &&
          typeof item.data === 'string' &&
          typeof item.mimeType === 'string' &&
          item.mimeType.startsWith('image/')
        ) {
          return (
            <img
              key={index}
              className="fb-tool-part__image"
              src={`data:${item.mimeType};base64,${item.data}`}
              alt={`${name} result`}
            />
          );
        }

        return (
          <pre key={index} className="fb-tool-part__content">
            {serialize(item)}
          </pre>
        );
      })}
      {Object.keys(rest).length > 0 && (
        <pre className="fb-tool-part__content">{serialize(rest)}</pre>
      )}
    </>
  );
}

export function ToolPart({
  part,
  renderers,
}: {
  part: DynamicToolUIPart | ToolUIPart<UITools>;
  renderers?: readonly ToolRenderer[];
}) {
  const { inline, docked } = useWaitingDecisions();

  if (docked.has(part.toolCallId)) return null;

  const card = <ToolPartCard part={part} renderers={renderers} />;

  if (!inline.has(part.toolCallId)) return card;

  return (
    <div className="fb-tool-part__waiting" data-waiting-tool-call={part.toolCallId} tabIndex={-1}>
      {card}
    </div>
  );
}

/** One tool call's card. `'composer'` draws a waiting call in the composer's place. */
export function ToolPartCard({
  part,
  renderers,
  placement,
}: {
  part: DynamicToolUIPart | ToolUIPart<UITools>;
  renderers?: readonly ToolRenderer[];
  placement?: 'composer';
}) {
  const actions = useToolActions();
  const name = getToolName(part);
  const icon = actions?.toolIcons?.[name];

  return (
    <ToolCardIconContext value={icon !== undefined && isIconName(icon) ? icon : undefined}>
      <ToolPartBody name={name} part={part} renderers={renderers} placement={placement} />
    </ToolCardIconContext>
  );
}

function ToolPartBody({
  name,
  part,
  renderers,
  placement,
}: {
  name: string;
  part: DynamicToolUIPart | ToolUIPart<UITools>;
  renderers?: readonly ToolRenderer[];
  placement?: 'composer';
}) {
  const provider = useChatProvider();
  const actions = useToolActions();
  const renderer = resolveToolRenderer(renderers ?? provider?.toolRenderers ?? [], name);
  const changes = use(RecordChangesContext)?.get(part.toolCallId);

  if (renderer) {
    const dismissToolCall = actions?.dismissToolCall;
    const props = actions?.isReadonly
      ? { part, isReadonly: true, channelLabel: actions.channelLabel }
      : !actions?.pendingToolCallIds.has(part.toolCallId)
        ? { part }
        : {
            part,
            addToolOutput: (output: unknown) =>
              actions.addToolOutput({ tool: name, toolCallId: part.toolCallId, output }),
            dismiss: dismissToolCall ? () => dismissToolCall(part.toolCallId) : undefined,
          };

    if (placement === 'composer') return <renderer.render {...props} placement="composer" />;

    if (renderer.panel) {
      return (
        <PanelToolCard
          label={actions?.toolLabels?.[name] ?? name}
          props={props}
          renderer={renderer}
        />
      );
    }

    return <renderer.render {...props} />;
  }

  if (changes?.length) return <RecordChangeCard changes={changes} part={part} />;

  return <GenericToolPart name={name} part={part} />;
}

function GenericToolPart({ name, part }: { name: string; part: ToolPartValue }) {
  const actions = useToolActions();
  const summary = summarize(part.input);
  const footer = useToolApprovalFooter(part);

  return (
    <ToolCard
      data-part="tool"
      data-state={part.state}
      icon="wrench"
      status={toolCardStatus(part, actions?.aborted)}
      title={actions?.toolLabels?.[name] ?? name}
      subtitle={summary}
      footer={footer}
    >
      <div className="fb-tool-part__body">
        {part.input !== undefined && (
          <pre className="fb-tool-part__content">{serialize(part.input)}</pre>
        )}
        {part.state === 'output-available' ? (
          <ToolOutput name={name} output={part.output} />
        ) : part.state === 'output-error' ? (
          <pre className="fb-tool-part__content">{part.errorText}</pre>
        ) : part.state === 'output-denied' ? (
          <pre className="fb-tool-part__content">{deniedReason(part.approval)}</pre>
        ) : null}
      </div>
    </ToolCard>
  );
}
