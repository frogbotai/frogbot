import { describe, expect, it } from 'vitest';

import {
  MAX_SUMMARY,
  reportSummary,
  runNote,
} from '../../../packages/plugins/plugin-deep-research/src/note.js';

describe('the done note', () => {
  it("takes the report's opening summary, between its title and first section, with short citations", () => {
    const markdown =
      '# Heat pumps\n\nGermany pays most [\\[1\\]](<https://a.example>).\nFrance follows [\\[2\\]](<https://b.example>).\n\n## Germany\n\nDetail.\n\n## Sources\n\n1. [A](<https://a.example>)\n';

    expect(reportSummary(markdown)).toBe('Germany pays most [1].\nFrance follows [2].');
  });

  it('takes the whole body when the report has no section, and cuts a long summary', () => {
    expect(reportSummary('# T\n\nOnly a summary.\n')).toBe('Only a summary.');

    const long = reportSummary(`# T\n\n${'word '.repeat(1000)}\n\n## Next`);

    expect(long.length).toBeLessThanOrEqual(MAX_SUMMARY);
    expect(long.endsWith('…')).toBe(true);
  });

  it('gives a done run its summary, first 5 cited sources and file, never the report', () => {
    const cited = Array.from({ length: 7 }, (_, index) => ({
      n: index + 1,
      title: `S${index + 1}`,
      url: `https://s${index + 1}.example`,
    }));

    const note = runNote(
      {
        id: 4,
        title: 'T',
        status: 'done',
        summary: 'Short.',
        cited,
        file: 'asset:9',
        markdown: '# T\n\nShort.\n\n## Long\n\nEverything.',
      },
      'files',
    );

    expect(note).toEqual({
      runId: '4',
      title: 'T',
      status: 'done',
      filesCollection: 'files',
      summary: 'Short.',
      sources: cited.slice(0, 5),
      file: 'asset:9',
    });
  });

  it('gives a failed run its error, and a cancelled run only its status', () => {
    expect(runNote({ id: 1, title: 'T', status: 'failed', error: 'Boom.', file: 'x' })).toEqual({
      runId: '1',
      title: 'T',
      status: 'failed',
      error: 'Boom.',
    });
    expect(runNote({ id: 1, title: 'T', status: 'cancelled', summary: 'x' })).toEqual({
      runId: '1',
      title: 'T',
      status: 'cancelled',
    });
  });

  it('keeps filesCollection on a done note only, so a failed or stopped note is just its fields', () => {
    const run = { id: 7, title: 'Frogs', cited: [], file: 'asset:3', error: null };

    expect(runNote({ ...run, status: 'cancelled' }, 'files')).toEqual({
      runId: '7',
      title: 'Frogs',
      status: 'cancelled',
    });
    expect(runNote({ ...run, status: 'failed', error: 'Boom.' }, 'files')).toEqual({
      runId: '7',
      title: 'Frogs',
      status: 'failed',
      error: 'Boom.',
    });
  });

  it('never cuts a summary inside a character', () => {
    const summary = reportSummary(`# T\n\n${'a'.repeat(MAX_SUMMARY - 2)}${'🐸'.repeat(20)}\n`);

    expect(summary.length).toBeLessThanOrEqual(MAX_SUMMARY);
    expect(summary).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
    );
    expect(reportSummary(`# T\n\n${'a'.repeat(MAX_SUMMARY - 3)}${'🐸'.repeat(20)}\n`)).toMatch(
      /a🐸…$/,
    );
  });
});
