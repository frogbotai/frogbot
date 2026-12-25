import { describe, expect, it, vi } from 'vitest';

let openCounts = () => undefined as void;
const counting = new Promise<void>((resolve) => (openCounts = resolve));
const seed = vi.fn(() => Promise.resolve());

vi.mock('../../../templates/crm/src/seed/index', () => ({
  hasRecords: async () => {
    await counting;

    return seed.mock.calls.length > 0;
  },
  seed,
}));

const { seedEndpoint } = await import('../../../templates/crm/src/seed/endpoint');

describe('crm seed endpoint', () => {
  it('runs the seed once when two requests arrive while the record count is still loading', async () => {
    const endpoint = seedEndpoint();
    const req = { user: { id: 1 } } as never;
    const pending = [0, 1].map(() => Promise.resolve(endpoint.handler(req)));

    openCounts();

    const responses = await Promise.all(pending);

    expect(seed).toHaveBeenCalledTimes(1);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
  });
});
