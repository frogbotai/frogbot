import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const form = vi.hoisted(() => ({ modified: true, saving: false, submit: vi.fn() }));

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({ config: { routes: { api: '/api' } } }),
  useDocumentInfo: () => ({ collectionSlug: 'journal', id: 1 }),
  useForm: () => ({ submit: form.submit }),
  useFormBackgroundProcessing: () => form.saving,
  useFormModified: () => form.modified,
  useFormProcessing: () => false,
  useLocale: () => undefined,
}));

const { useFlushDraft } =
  await import('../../../../../packages/ui/src/admin/views/panel/saveDraft.js');

const saved = { res: { ok: true } };

beforeEach(() => {
  Object.assign(form, { modified: true, saving: false });
  form.submit.mockReset();
});

function setup() {
  const { rerender, result } = renderHook(() => useFlushDraft());

  return {
    flush: result.current,
    show: (next: Partial<typeof form>) => {
      Object.assign(form, next);
      rerender();
    },
  };
}

it('counts a finished save as saved before the form shows as clean', async () => {
  form.submit.mockResolvedValueOnce(saved);

  await expect(setup().flush()).resolves.toBe(true);
  expect(form.submit).toHaveBeenCalledOnce();
});

it('saves again when an edit typed meanwhile overtook the save', async () => {
  let overtake!: () => void;

  form.submit
    .mockReturnValueOnce(new Promise((resolve) => (overtake = () => resolve(undefined))))
    .mockResolvedValueOnce(saved);

  const { flush, show } = setup();
  const done = flush();

  show({ saving: true });
  overtake();
  await act(() => Promise.resolve());

  expect(form.submit).toHaveBeenCalledOnce();

  show({ saving: false });

  await expect(done).resolves.toBe(true);
  expect(form.submit).toHaveBeenCalledTimes(2);
});

it('is not saved when edits overtook both saves', async () => {
  form.submit.mockResolvedValue(undefined);

  await expect(setup().flush()).resolves.toBe(false);
  expect(form.submit).toHaveBeenCalledTimes(2);
});

it('counts a dropped save as saved once the save that replaced it leaves the form clean', async () => {
  form.submit.mockResolvedValue(undefined);

  const { flush, show } = setup();

  show({ saving: true });

  const done = flush();

  await act(() => Promise.resolve());
  show({ modified: false, saving: false });

  await expect(done).resolves.toBe(true);
  expect(form.submit).toHaveBeenCalledOnce();
});
