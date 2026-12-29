import { mentionsOf } from '@frogbotai/richtext-lexical';
import { describe, expect, it } from 'vitest';

import { excerptAt } from '../../../packages/plugins/plugin-mentions/src/indexing/scan.js';

const chip = { chipId: 'chip-1', label: '', relationTo: 'companies', type: 'mention', value: 7 };
const paragraph = { children: [{ text: 'Call ', type: 'text' }, chip], type: 'paragraph' };
const rich = (child: object) => ({ root: { children: [child], type: 'root' } });
const excerpt = (value: object) => excerptAt(value, mentionsOf(value)[0]);

describe('excerptAt', () => {
  it('gives the paragraph around the chip', () => {
    expect(excerpt(rich(paragraph))).toBe('Call @…');
  });

  it('gives nothing inside a block, whose fields can have read access of their own', () => {
    const block = { fields: { blockType: 'callout', body: rich(paragraph) }, type: 'block' };

    expect(excerpt(rich(block))).toBe('');
  });
});
