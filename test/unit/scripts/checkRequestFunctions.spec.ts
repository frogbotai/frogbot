import { describe, expect, it } from 'vitest';

import { check } from '../../../scripts/check-request-functions.mjs';

const none = { payloadTyped: {}, rows: {} };

function found(typedByPayload: Record<string, boolean>) {
  return { frogbot: new Map(Object.entries(typedByPayload)), payload: Object.keys(typedByPayload) };
}

describe('check-request-functions', () => {
  it('passes when each function has a row that says how to call it', () => {
    const rows = { 'hooks.afterChange': { call: 'args' } };

    expect(check(found({ 'hooks.afterChange': false }), { ...none, rows })).toEqual([]);
  });

  it('ignores an option that only one of the two configs has', () => {
    const frogbot = new Map([['agents.access', false]]);

    expect(check({ frogbot, payload: ['email'] }, none)).toEqual([]);
  });

  it('reports a function with no row, and a row that does not say how to call it', () => {
    const rows = { 'access.read': { call: 'request' } };

    expect(
      check(found({ 'access.read': false, 'hooks.afterChange': false }), { ...none, rows }),
    ).toEqual([
      'access.read: its row needs a "call"',
      'hooks.afterChange: no row in test/req-frogbot/rows.json',
    ]);
  });

  it("reports a function typed with Payload's request, unless an exception covers it", () => {
    const options = found({ 'email.send': true, 'hooks.afterChange': true });

    expect(check(options, { ...none, payloadTyped: { 'email.*': 'adapter' } })).toEqual([
      "hooks.afterChange: FrogBot's type hands it Payload's request or instance",
    ]);
  });

  it('reports rows and exceptions that nothing needs any more', () => {
    expect(
      check(found({}), {
        payloadTyped: { 'email.*': 'adapter' },
        rows: { gone: { call: 'args' } },
      }),
    ).toEqual([
      "gone: row for an option FrogBot's config no longer has",
      'email.*: exception no longer needed; remove it from rows.json',
    ]);
  });
});
