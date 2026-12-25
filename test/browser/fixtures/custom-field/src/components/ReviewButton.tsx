'use client';

import { Button, useField, useForm, useFormProcessing } from '@frogbotai/ui/admin';

/** A review flow in Publish's place: Submit for review, then In review, then Publish once approved. */
export function ReviewButton() {
  const { setValue, value } = useField<string>({ path: 'review' });
  const { submit } = useForm();
  const processing = useFormProcessing();

  if (value === 'in-review') return <span data-testid="review-status">In review</span>;

  if (value === 'approved') {
    return (
      <Button
        disabled={processing}
        onClick={() => void submit({ overrides: { _status: 'published' } })}
        size="medium"
      >
        Publish
      </Button>
    );
  }

  return (
    <Button disabled={processing} onClick={() => setValue('in-review')} size="medium">
      Submit for review
    </Button>
  );
}
