import type { Field } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  cardDateTone,
  resolveCardDates,
} from '../../../../../packages/ui/src/admin/views/cards/blocks/cardFields';
import { fitMetaItems } from '../../../../../packages/ui/src/admin/views/cards/blocks/CardMeta.client';
import { hasCardImage } from '../../../../../packages/ui/src/admin/views/cards/thumbnail';
import { resolveFieldAtPath } from '../../../../../packages/ui/src/admin/views/fieldPath';
import { avatarColor } from '../../../../../packages/ui/src/components/user-avatar';

const fields: Field[] = [
  { name: 'title', type: 'text' },
  { name: 'startDate', type: 'date' },
  { name: 'dueDate', type: 'date' },
  { name: 'endNote', type: 'text' },
  { name: 'sendAt', type: 'date' },
  { name: 'restartedAt', type: 'date' },
  { name: 'ends_at', type: 'date' },
  {
    type: 'row',
    fields: [{ name: 'deal', type: 'group', fields: [{ name: 'closeDeadline', type: 'date' }] }],
  },
];

describe('cardDateTone', () => {
  it('is overdue before today, soon today and tomorrow, normal later, and normal once done', () => {
    expect(cardDateTone({ days: -1, done: false })).toBe('overdue');
    expect(cardDateTone({ days: 0, done: false })).toBe('soon');
    expect(cardDateTone({ days: 1, done: false })).toBe('soon');
    expect(cardDateTone({ days: 2, done: false })).toBe('normal');
    expect(cardDateTone({ days: -3, done: true })).toBe('normal');
    expect(cardDateTone({ days: 0, done: true })).toBe('normal');
  });

  it('is overdue today once the due time has passed, unless done', () => {
    expect(cardDateTone({ days: 0, done: false, passed: true })).toBe('overdue');
    expect(cardDateTone({ days: 0, done: true, passed: true })).toBe('normal');
  });
});

describe('resolveCardDates', () => {
  it('takes the first date field named like due, deadline or end, and a start beside it', () => {
    expect(resolveCardDates(fields, ['title', 'startDate', 'dueDate'])).toEqual({
      due: 'dueDate',
      start: 'startDate',
    });
    expect(resolveCardDates(fields, ['endNote', 'deal.closeDeadline'])).toEqual({
      due: 'deal.closeDeadline',
      start: undefined,
    });
  });

  it('matches whole words in the name, not parts of other words', () => {
    expect(resolveCardDates(fields, ['sendAt', 'restartedAt'])).toEqual({
      due: undefined,
      start: undefined,
    });
    expect(resolveCardDates(fields, ['restartedAt', 'ends_at'])).toEqual({
      due: 'ends_at',
      start: undefined,
    });
  });

  it('finds no due date without a matching date field, and then no start either', () => {
    expect(resolveCardDates(fields, ['title', 'startDate', 'endNote'])).toEqual({
      due: undefined,
      start: undefined,
    });
  });

  it('finds fields through rows and named groups', () => {
    expect(resolveFieldAtPath(fields, 'deal.closeDeadline')?.field.type).toBe('date');
    expect(resolveFieldAtPath(fields, 'deal.missing')).toBeUndefined();
  });
});

describe('fitMetaItems', () => {
  const items = [
    { left: 0, width: 22 },
    { left: 30, width: 60 },
    { left: 98, width: 80 },
  ];

  it('keeps every item when the row is wide enough', () => {
    expect(fitMetaItems(items, 178)).toBe(3);
  });

  it('folds trailing items, leaving room for the +N badge', () => {
    expect(fitMetaItems(items, 170)).toBe(2);
    expect(fitMetaItems(items, 100)).toBe(1);
    expect(fitMetaItems(items, 20)).toBe(0);
  });
});

describe('avatarColor', () => {
  it('gives one user the same color and spreads different users over the palette', () => {
    expect(avatarColor('42')).toBe(avatarColor('42'));
    expect(new Set(['1', '2', '3', '4', '5', '6', '7', '8'].map(avatarColor)).size).toBeGreaterThan(
      3,
    );
  });
});

describe('hasCardImage', () => {
  it('is false without an image field on a plain collection, so the board estimates no image', () => {
    expect(hasCardImage(false)).toBe(false);
    expect(hasCardImage({ fit: 'cover', upload: false })).toBe(false);
    expect(hasCardImage({ field: 'logo', fit: 'cover', upload: false })).toBe(true);
    expect(hasCardImage({ fit: 'contain', upload: true })).toBe(true);
  });
});
