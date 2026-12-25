import { describe, expect, it } from 'vitest';

import { wakeMessage } from '../../../packages/plugins/plugin-mentions/src/agents/text.js';

const text = (value: string) => ({ text: value, type: 'text', version: 1 });
const chip = {
  chipId: 'chip-1',
  kind: 'agent',
  label: 'Assistant',
  type: 'mention',
  value: 'assistant',
  version: 1,
};

const paragraph = (...children: object[]) => ({ children, type: 'paragraph', version: 1 });
const rich = (...children: object[]) => ({ root: { children, type: 'root', version: 1 } });
const block = (body: object) => ({
  fields: { blockType: 'callout', body, id: 'block-1' },
  type: 'block',
  version: 2,
});

const wake = (value: object) =>
  wakeMessage({
    chipId: 'chip-1',
    place: 'the Notes field',
    pointer: { id: 7, source: 'deals' },
    value,
  });

describe('wakeMessage', () => {
  it('sends the paragraph around a chip inside a block, and quotes the rest of the block and the field', () => {
    const message = wake(
      rich(
        paragraph(text('Outside the block.')),
        block(rich(paragraph(text('Summarize this '), chip), paragraph(text('Inside the block.')))),
      ),
    )!;

    const [request, quoted] = message.split('\nMentioned:');

    expect(request.trim()).toBe('Summarize this @Assistant');
    expect(quoted).toMatch(/```text\n[^]*Inside the block\.[^]*Outside the block\.[^]*\n```/);
  });

  it('sends the paragraph around a chip two blocks deep', () => {
    const inner = block(rich(paragraph(chip, text(' close it'))));
    const message = wake(
      rich(paragraph(text('Top.')), block(rich(paragraph(text('Middle.')), inner))),
    )!;

    const [request, quoted] = message.split('\nMentioned:');

    expect(request.trim()).toBe('@Assistant close it');
    expect(quoted).toMatch(/```text\n[^]*Middle\.[^]*Top\.[^]*\n```/);
  });

  it('quotes nothing when the chip sits alone', () => {
    const message = wake(rich(paragraph(text('Hi '), chip)))!;

    expect(message.split('\n')[0]).toBe('Hi @Assistant');
    expect(message).not.toContain('```');
  });
});
