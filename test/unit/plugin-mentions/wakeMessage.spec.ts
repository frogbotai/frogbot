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
const block = (body: object, fields: object = {}) => ({
  fields: { blockType: 'callout', body, id: 'block-1', ...fields },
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
    expect(quoted).toMatch(/```text\nOutside the block\.\n\nInside the block\.\n```/);
  });

  it('sends the paragraph around a chip two blocks deep', () => {
    const inner = block(rich(paragraph(chip, text(' close it'))));
    const message = wake(
      rich(paragraph(text('Top.')), block(rich(paragraph(text('Middle.')), inner))),
    )!;

    const [request, quoted] = message.split('\nMentioned:');

    expect(request.trim()).toBe('@Assistant close it');
    expect(quoted).toMatch(/```text\nTop\.\n\nMiddle\.\n```/);
  });

  it('quotes the rich text of every block, in the order it reads', () => {
    const side = rich(paragraph(text('Side text.')));
    const other = { blockType: 'columns', columns: [{ body: rich(paragraph(text('Column.'))) }] };
    const message = wake(
      rich(
        block(rich(paragraph(text('Check this '), chip)), { side }),
        paragraph(text('Between.')),
        { fields: other, type: 'block', version: 2 },
      ),
    )!;

    expect(message.split('\n')[0]).toBe('Check this @Assistant');
    expect(message).toMatch(/```text\nSide text\.\n\nBetween\.\n\nColumn\.\n```/);
  });

  it('quotes the rich text of an inline block that sits in the request', () => {
    const note = (value: string) => ({
      fields: { note: rich(paragraph(text(value))) },
      type: 'inlineBlock',
    });

    const link = { children: [note('In a link.')], fields: { url: '/terms' }, type: 'link' };
    const message = wake(rich(paragraph(note('Fine print.'), link, chip)))!;

    expect(message).toMatch(/```text\nFine print\.\n\nIn a link\.\n```/);
  });

  it('takes no JSON field of a block for rich text', () => {
    const files = { root: { children: ['src', { children: 2 }, null] } };
    const message = wake(rich(paragraph(text('Hi '), chip), block(files)))!;

    expect(message).not.toContain('```');
  });

  it("leaves out the text of records a block's fields point at", () => {
    const deal = { createdAt: '2026-01-01', notes: rich(paragraph(text('Another record.'))) };
    const message = wake(rich(block(rich(paragraph(text('Hi '), chip)), { deal })))!;

    expect(message).not.toContain('Another record.');
  });

  it('quotes nothing when the chip sits alone', () => {
    const message = wake(rich(paragraph(text('Hi '), chip)))!;

    expect(message.split('\n')[0]).toBe('Hi @Assistant');
    expect(message).not.toContain('```');
    expect(wake(rich(chip))).toContain('@Assistant');
  });
});
