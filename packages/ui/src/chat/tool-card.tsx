'use client';

import { Children, type ComponentProps, createContext, type ReactNode, use } from 'react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/collapsible.js';
import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import LoadingIcon from '../icons/icons/LoadingIcon.js';
import { type IconName, iconRegistry } from '../icons/registry.js';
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
};

const PREFIX: Partial<Record<ToolCardStatus, string>> = {
  error: 'Failed: ',
  denied: 'Denied: ',
  stopped: 'Stopped: ',
};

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
  status,
  subtitle,
  title,
  ...props
}: ToolCardProps) {
  const Icon = iconRegistry[icon];
  const body = Children.toArray(children).length > 0;
  const line = use(ToolCardLineContext);

  const header = (
    <>
      <span className={`fb-tool-card__icon fb-tool-card__icon--${status}`}>
        {status === 'running' ? (
          <LoadingIcon className="fb-tool-card__spinner" aria-label="Running" />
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
          <span className="fb-tool-card__subtitle">{subtitle}</span>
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
      {body && <CollapsibleContent className="fb-tool-card__body">{children}</CollapsibleContent>}
      {footer !== undefined && footer !== null && (
        <div className="fb-tool-card__footer">{footer}</div>
      )}
    </Collapsible>
  );
}

/**
 * The card status for a tool part's state. A call a stop cut off is `stopped`, not `error`: live,
 * while `aborted`, and once settled as an interrupted `output-error`.
 */
export function toolCardStatus(part: ToolPartValue, aborted = false): ToolCardStatus {
  if (part.state === 'output-available') return 'done';
  if (part.state === 'output-error') return isInterruptedCall(part) ? 'stopped' : 'error';
  if (part.state === 'output-denied') return 'denied';
  if (part.state === 'approval-requested' && part.approval.isAutomatic !== true) return 'awaiting';

  return aborted ? 'stopped' : 'running';
}

/** What an approval request's `descriptor` offers: a chat grant, and the mode approving switches to. */
export function approvalOffer(descriptor: unknown): { grant: boolean; switchMode?: string } {
  if (typeof descriptor !== 'object' || descriptor === null) return { grant: false };

  const { grant, switchMode } = descriptor as { grant?: unknown; switchMode?: unknown };

  return {
    grant: typeof grant === 'object' && grant !== null,
    ...(typeof switchMode === 'string' && switchMode ? { switchMode } : {}),
  };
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

  const offer = approvalOffer(part.approval.descriptor);
  const switchTo = offer.switchMode ? actions.modeLabels?.[offer.switchMode] : undefined;
  const switchMode = switchTo === undefined ? undefined : offer.switchMode;

  return (
    <ToolApproval
      reason={part.approval.requestReason}
      reasonRequired={!actions.denyWithoutReason}
      allowForChat={offer.grant}
      switchTo={switchTo}
      onAnswer={(answer) =>
        answerApproval(
          part.toolCallId,
          answer.approved && switchMode ? { ...answer, mode: switchMode } : answer,
        )
      }
    />
  );
}

/** What a tool's card shows for one call. */
export type ToolCardDescription = {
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
    const { body, icon, links, subtitle, title } = describe(part);
    const footer = useToolApprovalFooter(part);
    const actions = useToolActions();

    return (
      <ToolCard
        data-part="tool"
        icon={icon}
        status={toolCardStatus(part, actions?.aborted)}
        title={title}
        subtitle={subtitle}
        footer={footer}
      >
        {links && links.length > 0 && <LinkList items={links} />}
        {body}
      </ToolCard>
    );
  }

  return { kind, render: ToolCardRenderer };
}
