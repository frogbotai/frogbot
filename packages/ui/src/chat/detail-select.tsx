'use client';

import type { ChatDetail } from '@frogbotai/protocol';

import { ComposerSelect, type ComposerSelectOption } from './composer-select.js';

const options: readonly (ComposerSelectOption & { value: ChatDetail })[] = [
  { value: 'verbose', label: 'Verbose', icon: 'list' },
  { value: 'normal', label: 'Normal', icon: 'layers' },
  { value: 'focus', label: 'Focus', icon: 'message-square-text' },
];

export type DetailSelectProps = {
  value: ChatDetail;
  onChange: (value: ChatDetail) => void;
};

/**
 * Picks how much of a turn's work the chat shows: every step, each run folded into one line, or
 * only the answer.
 */
export function DetailSelect({ value, onChange }: DetailSelectProps) {
  const name = `Detail: ${options.find((option) => option.value === value)?.label ?? value}`;

  return (
    <ComposerSelect
      aria-label={name}
      title={name}
      className="fb-detail-select"
      value={value}
      options={options}
      onChange={(next) => {
        const picked = options.find((option) => option.value === next);

        if (picked) onChange(picked.value);
      }}
    />
  );
}
