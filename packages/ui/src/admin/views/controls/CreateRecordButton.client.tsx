'use client';

import { Button } from '@payloadcms/ui';

import PlusSignIcon from '../../../icons/icons/PlusSignIcon.js';
import { useRecordPanel } from '../panel/RecordPanelProvider.client.js';
import { useReadCreateDefaults } from './createDefaults.client.js';

/**
 * The view's create button, named for the record: `New task`. It opens the record panel in create
 * mode, or the full create page when the collection has no panel, filled in with what the view
 * sets, such as the calendar's selected day.
 */
export function CreateRecordButton({
  className,
  id = 'create-new-doc',
  label,
}: {
  className?: string;
  id?: string;
  /** `New task`: the record's singular label after the localized word for new. */
  label: string;
}) {
  const panel = useRecordPanel();
  const defaults = useReadCreateDefaults();

  return (
    <Button
      buttonStyle="primary"
      className={`fb-create-record${className ? ` ${className}` : ''}`}
      extraButtonProps={{ title: label }}
      icon={<PlusSignIcon aria-hidden size={16} />}
      iconPosition="left"
      id={id}
      onClick={() => panel.create(defaults())}
      size="medium"
    >
      {label}
    </Button>
  );
}
