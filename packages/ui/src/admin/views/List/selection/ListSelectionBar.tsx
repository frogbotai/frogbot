'use client';

import { Button, useTranslation } from '@payloadcms/ui';
import { type ComponentProps, Fragment, type ReactNode } from 'react';

const baseClass = 'list-selection';

/** Payload's selection bar: the count, then the list actions, then the selection actions. */
export function ListSelectionBar({
  count,
  ListActions,
  SelectionActions,
}: {
  count: number;
  ListActions?: ReactNode[];
  SelectionActions?: ReactNode[];
}) {
  const { t } = useTranslation();

  return (
    <div
      className={baseClass}
      onFocus={(event) => event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })}
    >
      <span className={`${baseClass}__count`}>
        {t('general:selectedCount', { count, label: '' })}
      </span>
      {ListActions && ListActions.length > 0 && (
        <Fragment>
          <span>&mdash;</span>
          <div className={`${baseClass}__actions`}>{ListActions}</div>
        </Fragment>
      )}
      {SelectionActions && SelectionActions.length > 0 && (
        <Fragment>
          <span>&mdash;</span>
          <div className={`${baseClass}__actions`}>{SelectionActions}</div>
        </Fragment>
      )}
    </div>
  );
}

/** A ghost button styled for the selection bar. */
export function ListSelectionButton({
  children,
  className,
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <Button
      {...props}
      buttonStyle="ghost"
      className={[`${baseClass}__button`, className].filter(Boolean).join(' ')}
    >
      {children}
    </Button>
  );
}
