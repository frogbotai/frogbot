import { describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  '@frogbotai/piece-google',
  () => import('../../../packages/pieces/piece-google/src/index.js'),
);

import { pieceFactoryDefinition } from '../../../packages/frogbot/src/pieces/definePiece.js';
import type { PieceActionDefinition } from '../../../packages/frogbot/src/pieces/types.js';
import { createGmail } from '../../../packages/pieces/piece-gmail/src/index.js';

type Summarize = Extract<
  NonNullable<PieceActionDefinition['summary']>,
  (...args: never[]) => string
>;

const send = pieceFactoryDefinition(createGmail).actions.find(({ slug }) => slug === 'send');
const summarize = send?.summary as Summarize;
const i18n = {
  language: 'en',
  fallbackLanguage: 'en',
  t: (key: string) => key,
} as Parameters<Summarize>[0]['i18n'];

describe('gmail send summary', () => {
  it('counts sent and drafted emails apart', () => {
    const calls = [{ draft: true }, { draft: false }, {}].map((input) => ({ input }));

    expect(summarize({ calls, i18n, t: i18n.t })).toBe('sent 2 and drafted 1 emails in Gmail');
  });
});
