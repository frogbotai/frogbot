import { describe, expect, it } from 'vitest';

import { parseExportTrainingDataArgs } from '../../../packages/plugins/plugin-ai-capture/src/commands/exportTrainingData.js';

describe('parseExportTrainingDataArgs', () => {
  it('parses space- and equals-separated options', () => {
    expect(
      parseExportTrainingDataArgs([
        '--where',
        '{"agent":{"equals":"support"}}',
        '--output=out.jsonl',
        '--page-size',
        '25',
      ]),
    ).toEqual({
      where: { agent: { equals: 'support' } },
      output: 'out.jsonl',
      pageSize: 25,
    });
  });

  it('defaults to no options', () => {
    expect(parseExportTrainingDataArgs([])).toEqual({});
  });

  it.each([
    [['--where', '{oops'], '--where must be valid JSON'],
    [['--page-size', 'x'], '--page-size must be a positive integer'],
    [['--page-size', '0'], '--page-size must be a positive integer'],
  ])('rejects %j', (args, message) => {
    expect(() => parseExportTrainingDataArgs(args)).toThrow(message);
  });

  it.each([
    [['--nope', '1'], 'ERR_PARSE_ARGS_UNKNOWN_OPTION'],
    [['--output'], 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE'],
  ])('refuses %j as a usage error', (args, code) => {
    expect(() => parseExportTrainingDataArgs(args)).toThrow(expect.objectContaining({ code }));
  });
});
