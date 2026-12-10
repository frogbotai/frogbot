import { beforeEach, describe, expect, it, vi } from 'vitest';

const count = vi.fn();
const frogbot = { count, createRequest: () => Promise.resolve(req) };
const req = { frogbot };

vi.mock('frogbot', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getCachedFrogBot: () => frogbot,
}));

vi.mock('@frogbotai/plugin-notifications', () => ({ notify: vi.fn() }));

vi.mock('../../../templates/agency/src/components/SeedButton', () => ({
  SeedButton: () => null,
}));

const { SeedPanel } = await import('../../../templates/agency/src/components/SeedPanel');
const { SeedButton } = await import('../../../templates/agency/src/components/SeedButton');

beforeEach(() => {
  count.mockReset();
});

describe("the agency template's Seed panel", () => {
  it('shows the button while every sample collection is empty, trash included', async () => {
    count.mockResolvedValue({ totalDocs: 0 });

    expect((await SeedPanel())?.type).toBe(SeedButton);
    expect(count).toHaveBeenCalledTimes(10);
    expect(count).toHaveBeenCalledWith({
      collection: 'invoices',
      overrideAccess: true,
      req,
      trash: true,
    });
  });

  it('renders nothing once any sample collection has a record', async () => {
    count.mockImplementation(({ collection }: { collection: string }) =>
      Promise.resolve({ totalDocs: collection === 'playbooks' ? 1 : 0 }),
    );

    expect(await SeedPanel()).toBeNull();
  });
});
