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

  it('wants defaultDuration in whole minutes of at least one snap step', () => {
    for (const defaultDuration of [0, -30, 10, 22.5, '30']) {
      expect(problems({ type: 'calendar', start: 'due', defaultDuration })).toEqual([
        `[frogbot] Collection "tasks" calendar view "calendar" has defaultDuration ${JSON.stringify(defaultDuration)}; use whole minutes of at least its snap (15).`,
      ]);
    }

    expect(problems({ type: 'calendar', start: 'due', defaultDuration: 15 })).toEqual([]);
    expect(problems({ type: 'calendar', start: 'due', defaultDuration: 5, snap: 5 })).toEqual([]);
    expect(problems({ type: 'calendar', start: 'due', snap: 0 })).toEqual([
      '[frogbot] Collection "tasks" calendar view "calendar" has snap 0; use a whole number of minutes above 0.',
    ]);
  });

  it('wants workHours to start before they end, within the day', () => {
    for (const workHours of [
      { start: 18, end: 9 },
      { start: 9, end: 9 },
      { start: -1, end: 17 },
      { start: 9, end: 25 },
      { start: '9', end: 17 },
      { start: 9 },
    ]) {
      expect(problems({ type: 'calendar', start: 'due', workHours })).toEqual([
        `[frogbot] Collection "tasks" calendar view "calendar" has workHours ${JSON.stringify(workHours)}; use hours from 0 to 24, with start before end.`,
      ]);
    }

    expect(
      problems({ type: 'calendar', start: 'due', workHours: { start: 9, end: 17.5 } }),
    ).toEqual([]);
    expect(problems({ type: 'calendar', start: 'due', workHours: { start: 0, end: 24 } })).toEqual(
      [],
    );
  });

  it('wants snap to divide an hour', () => {
    for (const snap of [7, 45, 90]) {
      expect(problems({ type: 'calendar', start: 'due', snap })).toEqual([
        `[frogbot] Collection "tasks" calendar view "calendar" has snap ${snap}; use a whole number of minutes that divides 60.`,
      ]);
    }

    for (const snap of [1, 5, 15, 20, 30, 60]) {
      expect(problems({ type: 'calendar', start: 'due', snap })).toEqual([]);
    }

    expect(problems({ type: 'calendar', start: 'due', snap: '15' })).toEqual([
      '[frogbot] Collection "tasks" calendar view "calendar" has snap "15"; use a whole number of minutes above 0.',
    ]);
    expect(problems({ type: 'calendar', start: 'due', snap: 20, defaultDuration: 15 })).toEqual([
      '[frogbot] Collection "tasks" calendar view "calendar" has defaultDuration 15; use whole minutes of at least its snap (20).',
    ]);
  });

  it('takes only false for inlineAdd', () => {
    for (const type of ['list', 'board']) {
      for (const inlineAdd of [true, { defaults: { status: 'todo' } }, 'false']) {
        expect(problems({ type, inlineAdd })).toEqual([
          `[frogbot] Collection "tasks" ${type} view "${type}" has inlineAdd ${JSON.stringify(inlineAdd)}, which can only be false; leave it out to keep inline add on.`,
        ]);
      }

      expect(problems({ type, inlineAdd: false })).toEqual([]);
      expect(problems({ type, inlineAdd: undefined })).toEqual([]);
    }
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
      '[frogbot] Collection "tasks" timeline view "timeline" has defaultMode "weak", which is not one of its modes (week). Add it to modes or pick one of them. Did you mean "week"?',
    ]);
  });

  it('lets only the timeline have quarter and auto', () => {
    expect(
      problems({ type: 'timeline', start: 'due', modes: ['week', 'quarter'], defaultMode: 'auto' }),
    ).toEqual([]);
    expect(problems({ type: 'calendar', start: 'due', modes: ['quarter'] })[0]).toContain(
      "has modes [\"quarter\"]; use a non-empty list of distinct 'day', 'week', 'month'.",
    );
    expect(problems({ type: 'calendar', start: 'due', defaultMode: 'auto' })[0]).toContain(
      'has defaultMode "auto", which is not one of its modes',
    );
  });

  it('checks defaultFields names', () => {
    expect(
      problems({ type: 'list', defaultFields: ['titel', 'createdAt', 'status.x', 'actions'] }),
    ).toEqual([
      '[frogbot] Collection "tasks" list view "list" defaultFields names "titel", which is not a field. Did you mean "title"?',
      '[frogbot] Collection "tasks" list view "list" defaultFields names "status.x", which is not a field.',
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
      'has color "notes", which must name a select or radio field.',
    );
  });

  it('checks a timeline’s collapsed bands like a board’s columns', () => {
    expect(
      problems({ type: 'timeline', start: 'due', groupBy: 'status', collapsed: ['done'] }),
    ).toEqual([]);
    expect(
      problems({ type: 'timeline', start: 'due', groupBy: 'status', collapsed: ['dnoe'] }),
    ).toEqual([
      '[frogbot] Collection "tasks" timeline view "timeline" collapsed names "dnoe", which is not a "status" value (todo, doing, done). Did you mean "done"?',
    ]);
    expect(
      problems({ type: 'timeline', start: 'due', groupBy: 'status', collapsed: 'done' })[0],
    ).toContain('collapsed must be a list of band values.');
    expect(problems({ type: 'timeline', start: 'due', collapsed: ['done'] })).toEqual([
      '[frogbot] Collection "tasks" timeline view "timeline" collapsed needs groupBy, because only grouped bands can fold.',
    ]);
  });

  it('checks the list row color and starting row height', () => {
    expect(problems({ type: 'list', color: 'status', rowHeight: 'compact' })).toEqual([]);
    expect(problems({ type: 'list', rowHeight: 44 })).toEqual([]);
    expect(problems({ type: 'list', color: 'notes' })[0]).toContain(
      'has color "notes", which must name a select or radio field.',
    );
    expect(problems({ type: 'list', rowHeight: 'huge' })).toEqual([
      `[frogbot] Collection "tasks" list view "list" has rowHeight "huge", which must be 'compact', 'default', 'tall' or a number of pixels.`,
    ]);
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

  it('reports an unknown view type instead of throwing', () => {
    expect(problems({ type: 'kanban' })).toEqual([
      '[frogbot] Collection "tasks" kanban view "kanban" has an unknown type "kanban".',
    ]);
    expect(problems({ type: 'calender', start: 'due' })[0]).toContain('Did you mean "calendar"?');
  });

  it('accepts the fields Payload adds for auth and uploads', () => {
    const users = {
      slug: 'users',
      auth: { maxLoginAttempts: 5, verify: true },
      fields: [{ name: 'name', type: 'text' }],
    } as CollectionConfig;

    const media = { slug: 'media', upload: true, fields: [] } as CollectionConfig;

    expect(
      problems(
        { type: 'list', defaultFields: ['email', '_verified', 'loginAttempts', 'lockUntil'] },
        users,
      ),
    ).toEqual([]);
    expect(
      problems({ type: 'list', defaultFields: ['focalX', 'focalY', 'original.url'] }, media),
    ).toEqual([]);
    expect(
      problems({ type: 'list', defaultFields: ['_verified'] }, { ...users, auth: true }),
    ).toHaveLength(1);
  });

  describe('dot paths', () => {
    const nested: CollectionConfig = {
      slug: 'tasks',
      fields: [
        { name: 'title', type: 'text' },
        { name: 'due', type: 'date' },
        { name: 'owner', type: 'relationship', relationTo: 'users' },
        {
          name: 'meta',
          type: 'group',
          fields: [
            { name: 'internal', type: 'text' },
            { name: 'priority', type: 'select', options: ['low', 'high'] },
          ],
        },
        {
          type: 'tabs',
          tabs: [{ name: 'details', fields: [{ name: 'notes', type: 'textarea' }] }],
        },
      ],
    };

    it('checks every segment of a defaultFields path, stopping at relationships', () => {
      expect(problems({ type: 'list', defaultFields: ['meta.priorty'] }, nested)[0]).toContain(
        'defaultFields names "meta.priorty", which is not a field. Did you mean "meta.priority"?',
      );
      expect(problems({ type: 'list', defaultFields: ['title.x'] }, nested)).toHaveLength(1);
      expect(
        problems(
          { type: 'list', defaultFields: ['meta.internal', 'details.notes', 'owner.name'] },
          nested,
        ),
      ).toEqual([]);
    });

    it('checks every segment of an admin.panel.hidden path', () => {
      const hidden = (paths: string[]) =>
        problems({ type: 'list' }, { ...nested, admin: { panel: { hidden: paths } } });

      expect(hidden(['meta.internl'])[0]).toContain(
        'names "meta.internl", which is not a field. Did you mean "meta.internal"?',
      );
      expect(hidden(['meta.internal', 'details.notes'])).toEqual([]);
    });

    it('takes a dot-path board color and groupBy, as the calendar and timeline do', () => {
      expect(
        problems(
          { type: 'board', groupBy: 'meta.priority', collapsed: ['high'], color: 'meta.priority' },
          nested,
        ),
      ).toEqual([]);
      expect(
        problems({ type: 'board', groupBy: 'meta.priority', collapsed: ['hgh'] }, nested)[0],
      ).toContain('Did you mean "high"?');
    });
  });

  it('checks collapsed against a checkbox groupBy, and refuses it on a groupBy without fixed columns', () => {
    const flagged = {
      ...tasks,
      fields: [...tasks.fields, { name: 'flagged', type: 'checkbox' }],
    } as CollectionConfig;

    expect(problems({ type: 'board', groupBy: 'flagged', collapsed: ['true'] }, flagged)).toEqual(
      [],
    );
    expect(
      problems({ type: 'board', groupBy: 'flagged', collapsed: ['yes'] }, flagged)[0],
    ).toContain('collapsed names "yes", which is not a "flagged" value (true, false).');
    expect(problems({ type: 'board', groupBy: 'title', collapsed: ['x'] })[0]).toContain(
      'collapsed only works when groupBy is a select, radio or checkbox field.',
    );
  });
});
