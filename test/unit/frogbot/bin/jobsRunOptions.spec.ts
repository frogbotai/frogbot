import { describe, expect, it } from 'vitest';

import { commandHelp } from '../../../../packages/frogbot/src/bin/help.js';
import { parseJobsRunOptions } from '../../../../packages/frogbot/src/bin/jobsRunOptions.js';

describe('jobs:run options', () => {
  it('defaults to ten jobs from the default queue every minute without scheduling', () => {
    expect(parseJobsRunOptions([])).toEqual({
      cron: '* * * * *',
      limit: 10,
      queue: 'default',
      allQueues: false,
      handleSchedules: false,
    });

    expect(commandHelp('jobs:run')).toContain('every minute');
    expect(commandHelp('jobs:run')).toContain('default: 10; 0 runs no jobs');
  });

  it('parses separate and equals values and scheduler-only mode', () => {
    expect(
      parseJobsRunOptions([
        '--cron=*/5 * * * * *',
        '--limit',
        '0',
        '--all-queues',
        '--handle-schedules',
      ]),
    ).toEqual({
      cron: '*/5 * * * * *',
      limit: 0,
      allQueues: true,
      handleSchedules: true,
    });

    expect(parseJobsRunOptions(['--queue=mail=priority', '--limit=6']).queue).toBe('mail=priority');

    expect(parseJobsRunOptions(['--cron', '*/5 * * * * *', '--queue', 'mail']).cron).toBe(
      '*/5 * * * * *',
    );
  });

  it.each(['-1', '1.5', 'NaN', 'Infinity', '1e2', '0x10', '+1', ' 1 ', '9007199254740992'])(
    'rejects invalid limit %s',
    (value) => {
      expect(() => parseJobsRunOptions([`--limit=${value}`])).toThrow('nonnegative safe integer');
    },
  );

  it.each([
    ['--cron', 'Invalid --cron expression'],
    ['--limit', 'nonnegative safe integer'],
    ['--queue', '--queue requires a value'],
  ])('rejects missing and empty %s values', (flag, empty) => {
    expect(() => parseJobsRunOptions([flag])).toThrow('argument missing');
    expect(() => parseJobsRunOptions([flag, '--handle-schedules'])).toThrow('ambiguous');
    expect(() => parseJobsRunOptions([flag, '-1'])).toThrow('ambiguous');
    expect(() => parseJobsRunOptions([`${flag}=`])).toThrow(empty);
    expect(() => parseJobsRunOptions([flag, ' '])).toThrow(empty);
  });

  it.each([
    ['--queue', 'mail', '--all-queues'],
    ['--all-queues', '--queue=mail'],
  ])('rejects conflicting queue selection %j', (...args) => {
    expect(() => parseJobsRunOptions(args)).toThrow('mutually exclusive');
  });

  it.each([
    ['--limit', '1', '--limit=2'],
    ['--all-queues', '--all-queues'],
  ])('rejects duplicate options %j', (...args) => {
    expect(() => parseJobsRunOptions(args)).toThrow('Duplicate option');
  });

  it.each(['--all-queues=false', '--handle-schedules=true'])(
    'rejects a boolean value for %s',
    (arg) => {
      expect(() => parseJobsRunOptions([arg])).toThrow('does not take an argument');
    },
  );

  it.each([
    ['--unknown', 'Unknown option'],
    ['-q', 'Unknown option'],
    ['mail', 'Unexpected argument'],
  ])('rejects unknown argument %s', (arg, message) => {
    expect(() => parseJobsRunOptions([arg])).toThrow(message);
  });

  it.each(['invalid', '* * *', '60 * * * * *', '2026-10-01T00:00:00Z'])(
    'rejects invalid cron %s before boot',
    (cron) => {
      expect(() => parseJobsRunOptions(['--cron', cron])).toThrow('Invalid --cron expression');
    },
  );
});
