import type { CollectionConfig, CollectionView } from 'frogbot';
import { InvalidConfiguration } from 'payload';
import { describe, expect, it, vi } from 'vitest';

import {
  didYouMean,
  editDistance,
  findViewConfigProblems,
  reportViewConfigProblems,
} from '../../../../packages/frogbot/src/admin/views/validate.js';

const tasks: CollectionConfig = {
  slug: 'tasks',
  fields: [
    { name: 'title', type: 'text' },
    { name: 'status', type: 'select', options: ['todo', 'doing', 'done'] },
    { name: 'notes', type: 'textarea' },
    { name: 'due', type: 'date' },
    { type: 'row', fields: [{ name: 'actions', type: 'ui', admin: { components: {} } }] },
  ],
};

const problems = (
  view: Record<string, unknown>,
  collection: CollectionConfig = tasks,
  defaultLimit = 50,
) =>
  findViewConfigProblems(
    collection,
    [{ slug: String(view.type), ...view } as CollectionView & { slug: string }],
    { defaultLimit },
  );

describe('view config validation', () => {
  it('counts edits and suggests only close names', () => {
    expect(editDistance('groupBy', 'groupby')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
    expect(didYouMean('gropBy', ['groupBy', 'filter'])).toBe(' Did you mean "groupBy"?');
    expect(didYouMean('zzzz', ['groupBy', 'filter'])).toBe('');
  });

  it('accepts a valid view of every type', () => {
    expect(problems({ type: 'list', defaultFields: ['title', 'status'], summary: {} })).toEqual([]);
    expect(
      problems({ type: 'board', groupBy: 'status', collapsed: ['done'], color: 'status' }),
    ).toEqual([]);
    expect(
      problems({ type: 'calendar', start: 'due', modes: ['week'], defaultMode: 'week' }),
    ).toEqual([]);
    expect(problems({ type: 'timeline', start: 'due', defaultMode: 'month' })).toEqual([]);
  });

  it('names unknown keys and components with the closest one', () => {
    expect(problems({ type: 'board', gropBy: 'status' })).toEqual([
      '[frogbot] Collection "tasks" board view "board" has an unknown key "gropBy". Did you mean "groupBy"?',
    ]);
    expect(problems({ type: 'calendar', start: 'due', components: { Evnt: './E#E' } })).toEqual([
      '[frogbot] Collection "tasks" calendar view "calendar" has an unknown component "Evnt". Did you mean "Event"?',
    ]);
    expect(problems({ type: 'list', components: { Loading: './L#L' } })[0]).toContain(
      'unknown component "Loading"',
    );
  });

  it('says what replaced a retired key, and where pagination belongs', () => {
    expect(problems({ type: 'timeline', start: 'due', scales: ['week'] })[0]).toContain(
      'sets "scales", which is gone: it is now `modes`',
    );
    expect(problems({ type: 'list', searchableFields: ['title'] })[0]).toContain(
      "search now uses the collection's `search` config",
    );
    expect(problems({ type: 'calendar', start: 'due', pagination: {} })[0]).toContain(
      'sets "pagination", which only list, board and gallery views use.',
    );
  });

  it('checks modes and the default mode', () => {
    expect(problems({ type: 'calendar', start: 'due', modes: ['year'] })[0]).toContain(
      'has modes ["year"]',
    );
    expect(
      problems({ type: 'timeline', start: 'due', modes: ['week'], defaultMode: 'weak' }),
    ).toEqual([
      '[frogbot] Collection "tasks" timeline view "timeline" has defaultMode "weak", which is not one of its modes (week). Did you mean "week"?',
    ]);
  });

  it('checks defaultFields names', () => {
    expect(
      problems({ type: 'list', defaultFields: ['titel', 'createdAt', 'status.x', 'actions'] }),
    ).toEqual([
      '[frogbot] Collection "tasks" list view "list" defaultFields names "titel", which is not a field. Did you mean "title"?',
    ]);
  });

  it('knows the fields uploads, sign-in, drafts and trash add', () => {
    const media: CollectionConfig = {
      slug: 'media',
      auth: true,
      fields: [],
      trash: true,
      upload: true,
      versions: { drafts: true },
    };

    expect(
      problems(
        {
          type: 'list',
          defaultFields: [
            'filename',
            'mimeType',
            'filesize',
            'email',
            '_status',
            'deletedAt',
            'createdBy',
          ],
        },
        media,
      ),
    ).toEqual([]);
    expect(problems({ type: 'list', defaultFields: ['filename'] })[0]).toContain(
      'names "filename", which is not a field.',
    );
    expect(
      problems({ type: 'list', defaultFields: ['updatedBy'] }, { ...tasks, authorship: false }),
    ).toHaveLength(1);
  });

  it('checks page sizes against the size a view opens at', () => {
    expect(problems({ type: 'list', pagination: { limits: [10, 50] } })).toEqual([]);
    expect(problems({ type: 'list', pagination: { limits: [10, 25] } })[0]).toContain(
      'must include the page size it opens at, 50 (the default); set defaultLimit to one of them.',
    );
    expect(problems({ type: 'gallery', pagination: { limits: [25] } })).toEqual([]);
    expect(
      problems({ type: 'board', pagination: { defaultLimit: 20, limits: [10] } })[0],
    ).toContain('must include the page size it opens at, 20.');
    expect(problems({ type: 'list', pagination: { defaultLimit: 0 } })[0]).toContain(
      'pagination.defaultLimit must be a whole number above 0.',
    );
  });

  it('checks collapsed columns and the card color', () => {
    expect(problems({ type: 'board', groupBy: 'status', collapsed: ['dnoe'] })).toEqual([
      '[frogbot] Collection "tasks" board view "board" collapsed names "dnoe", which is not a "status" value (todo, doing, done). Did you mean "done"?',
    ]);
    expect(problems({ type: 'board', groupBy: 'status', color: 'notes' })[0]).toContain(
      'has color "notes", which must name a top-level select or radio field.',
    );
  });

  it('checks the panel hidden fields', () => {
    const withPanel = (panel: Record<string, unknown>) =>
      findViewConfigProblems({ ...tasks, admin: { panel } }, [], {
        defaultLimit: 50,
      });

    expect(withPanel({ hidden: ['notes'] })).toEqual([]);
    expect(withPanel({ hidden: ['nots'] })).toEqual([
      '[frogbot] Collection "tasks" admin.panel.hidden names "nots", which is not a field. Did you mean "notes"?',
    ]);
    expect(withPanel({ hidden: ['status'], properties: ['status'] })).toEqual([
      '[frogbot] Collection "tasks" admin.panel.hidden names "status", which admin.panel.properties also lists.',
    ]);
  });

  it('throws in development and warns in production', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(() => reportViewConfigProblems(['a', 'b'], false)).toThrow(InvalidConfiguration);
    expect(() => reportViewConfigProblems(['a', 'b'], true)).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(() => reportViewConfigProblems([], false)).not.toThrow();

    warn.mockRestore();
  });
});
