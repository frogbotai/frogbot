'use client';

import {
  Children,
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useLayoutEffect,
  useRef,
} from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/collapsible.js';
import { GlowSpinner } from '../components/glow-spinner.js';
import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import { type IconName, iconRegistry } from '../icons/registry.js';
import { commandFailure } from './command-failure.js';
import { isInterruptedCall } from './interrupted.js';
import { LinkList, type LinkListItem } from './link-list.js';
import { useToolActions } from './tool-actions.js';
import { ToolApproval } from './tool-approval.js';
import type { ToolPartValue, ToolRenderer, ToolRendererProps } from './tool-registry.js';

/** Where a tool call is: running, waiting for approval, finished, failed, refused, or stopped. */
export type ToolCardStatus = 'running' | 'awaiting' | 'done' | 'error' | 'denied' | 'stopped';

export type ToolCardProps = Omit<ComponentProps<typeof Collapsible>, 'title' | 'children'> & {
  /** The tool's icon, by its registry name; green when done, red when failed or denied, muted when stopped. */
  icon: IconName;
  status: ToolCardStatus;
  title: ReactNode;
  subtitle?: ReactNode;
  /** The collapsible body; without it the card has no chevron. */
  children?: ReactNode;
  /** Always shown below the header and body, such as the actions a person must take. */
  footer?: ReactNode;
  /** What the call has sent so far with `ctx.output`, shown under the header while it runs. */
  liveOutput?: string;
};

const PREFIX: Partial<Record<ToolCardStatus, string>> = {
  error: 'Failed: ',
  denied: 'Denied: ',
  stopped: 'Stopped: ',
};

/** The logo of the tool a card draws, such as its piece's `brand-notion`; it replaces the card's own icon. */
export const ToolCardIconContext = createContext<IconName | undefined>(undefined);

/** Whether tool cards show as one-line steps that open to the card, as inside a folded run. */
export const ToolCardLineContext = createContext(false);

/**
 * A tool call as a rounded card: status icon, title, optional subtitle and a collapsible body.
 * Inside `ToolCardLineContext` it is one line until opened.
 */
export function ToolCard({
  children,
  className,
  footer,
  icon,
  liveOutput,
  status,
  subtitle,
  title,
  ...props
}: ToolCardProps) {
  const logo = use(ToolCardIconContext);
  const Icon = iconRegistry[logo ?? icon];
  const body = Children.toArray(children).length > 0;
  const line = use(ToolCardLineContext);

  const header = (
    <>
      <span
        className={`fb-tool-card__icon fb-tool-card__icon--${status}${logo ? ' fb-tool-card__icon--logo' : ''}`}
      >
        {status === 'running' ? (
          <GlowSpinner className="fb-tool-card__spinner" label="Running" />
        ) : (
          <Icon aria-hidden />
        )}
      </span>
      <span className="fb-tool-card__text">
        <span className="fb-tool-card__title">
          {PREFIX[status]}
          {title}
        </span>
        {subtitle !== undefined && subtitle !== null && subtitle !== '' && (
          <span className="fb-tool-card__subtitle" dir="auto">
            {subtitle}
          </span>
        )}
      </span>
      {body && <ChevronDownIcon className="fb-tool-card__chevron" aria-hidden />}
    </>
  );

  return (
    <Collapsible
      data-status={status}
      className={`fb-tool-card${line ? ' fb-tool-card--line' : ''}${className ? ` ${className}` : ''}`}
      {...props}
    >
      {body ? (
        <CollapsibleTrigger className="fb-tool-card__header">{header}</CollapsibleTrigger>
      ) : (
        <div className="fb-tool-card__header">{header}</div>
      )}
      {status === 'running' && liveOutput !== undefined && liveOutput !== '' && (
        <LiveOutput text={liveOutput} />
      )}
      {body && <CollapsibleContent className="fb-tool-card__body">{children}</CollapsibleContent>}
      {footer !== undefined && footer !== null && (
        <div className="fb-tool-card__footer">{footer}</div>
      )}
    </Collapsible>
  );
}

function LiveOutput({ text }: { text: string }) {
  const ref = useRef<HTMLPreElement>(null);
  const atEnd = useRef(true);

  useLayoutEffect(() => {
    const element = ref.current;

    if (element && atEnd.current) element.scrollTop = element.scrollHeight;
  }, [text]);

  return (
    <pre
      ref={ref}
      className="fb-tool-card__live"
      role="log"
      aria-label="Live output"
      onScroll={({ currentTarget: { clientHeight, scrollHeight, scrollTop } }) => {
        atEnd.current = scrollHeight - scrollTop - clientHeight < 8;
      }}
    >
      {text}
    </pre>
  );
}

/** What `ctx.output` has sent for a call, or `undefined` when it sent nothing. */
export function useLiveOutput(toolCallId: string): string | undefined {
  return useToolActions()?.liveOutput?.get(toolCallId);
}

/**
 * The card status for a tool part's state. A call a stop cut off is `stopped`, not `error`: live,
 * while `aborted`, and once settled as an interrupted `output-error`.
 */
export function toolCardStatus(part: ToolPartValue, aborted = false): ToolCardStatus {
  if (part.state === 'output-available') return commandFailure(part) ? 'error' : 'done';
  if (part.state === 'output-error') return isInterruptedCall(part) ? 'stopped' : 'error';
  if (part.state === 'output-denied') return 'denied';
  if (part.state === 'approval-requested' && part.approval.isAutomatic !== true) return 'awaiting';

  return aborted ? 'stopped' : 'running';
}

/** The approve-or-deny footer for a call waiting on a person, or `undefined` when none is due. */
export function useToolApprovalFooter(part: ToolPartValue): ReactNode {
  const actions = useToolActions();
  const answerApproval = actions?.answerApproval;

  if (
    part.state !== 'approval-requested' ||
    part.approval.isAutomatic === true ||
    !answerApproval ||
    actions?.isReadonly
  ) {
    return undefined;
  }

  return (
    <ToolApproval
      reason={part.approval.requestReason}
      reasonRequired={!actions.denyWithoutReason}
      onAnswer={(answer) => answerApproval(part.toolCallId, answer)}
    />
  );
}

/** What a tool's card shows for one call. */
export type ToolCardDescription = {
  /** Open the details initially, including when a streaming call becomes an approval. */
  defaultOpen?: boolean;
  icon: IconName;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Rows of links, shown first in the body. */
  links?: readonly LinkListItem[];
  body?: ReactNode;
};

/** A `ToolRenderer` that draws `kind`'s calls as a `ToolCard` described by `describe`. */
export function toolCard(
  kind: string,
  describe: (part: ToolPartValue) => ToolCardDescription,
): ToolRenderer {
  function ToolCardRenderer({ part }: ToolRendererProps) {
    const { body, defaultOpen, icon, links, subtitle, title } = describe(part);
    const footer = useToolApprovalFooter(part);
    const actions = useToolActions();

    return (
      <ToolCard
        key={defaultOpen ? 'expanded' : 'compact'}
        defaultOpen={defaultOpen}
        data-part="tool"
        icon={icon}
        status={toolCardStatus(part, actions?.aborted)}
        title={title}
        subtitle={subtitle}
        footer={footer}
        liveOutput={actions?.liveOutput?.get(part.toolCallId)}
      >
        {links && links.length > 0 && <LinkList items={links} />}
        {body}
      </ToolCard>
    );
  }

  return { kind, render: ToolCardRenderer };
}
