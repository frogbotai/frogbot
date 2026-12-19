import { describe, expect, it, vi } from 'vitest';

import { sanitizeCollection } from '../../../../../packages/frogbot/src/collections/config/sanitize.js';
import type { CollectionConfig } from '../../../../../packages/frogbot/src/collections/config/types.js';
import { isMissingFileHandler } from '../../../../../packages/frogbot/src/uploads/missingFile.js';

const sanitize = (auth: unknown, hooks?: CollectionConfig['hooks']) =>
  sanitizeCollection({ slug: 'users', auth, fields: [], hooks } as CollectionConfig, vi.fn(), {
    resolveFrogBot: vi.fn(),
  });

describe('sanitizeCollection auth', () => {
  it.each([true, false])('rejects useAPIKey: %s and points to the API keys docs', (value) => {
    expect(() => sanitize({ useAPIKey: value })).toThrow(
      "[frogbot] Collection 'users' auth has no built-in API keys. Remove useAPIKey and see https://docs.frogbot.ai/authentication/api-keys.",
    );
  });

  it('never passes useAPIKey through to Payload', () => {
    const collection = sanitize({ tokenExpiration: 60 });

    expect(collection.auth).toEqual({ tokenExpiration: 60 });
  });

  it('keeps maxSessionAge in FrogBot and wraps the collection refresh hooks with the cap', async () => {
    const existingRefresh = vi.fn();
    const existingAfterRefresh = vi.fn();
    const collection = sanitize(
      { tokenExpiration: 60, maxSessionAge: 60 },
      { refresh: [existingRefresh], afterRefresh: [existingAfterRefresh] },
    );

    expect(collection.auth).toEqual({ tokenExpiration: 60 });

    const [check, existing, sign] = collection.hooks?.refresh ?? [];

    expect(collection.hooks?.refresh).toHaveLength(3);
    expect(check).not.toBe(sign);

    await existing({ req: {} } as never);

    expect(existingRefresh).toHaveBeenCalledOnce();

    const [guard, afterRefresh] = collection.hooks?.afterRefresh ?? [];

    expect(collection.hooks?.afterRefresh).toHaveLength(2);

    await afterRefresh({ req: {} } as never);

    expect(existingAfterRefresh).toHaveBeenCalledOnce();
    expect(guard).not.toBe(afterRefresh);
  });
});

describe('sanitizeCollection upload', () => {
  const upload = (value: unknown) =>
    sanitizeCollection({ slug: 'pins', upload: value, fields: [] } as CollectionConfig, vi.fn(), {
      resolveFrogBot: vi.fn(),
    }).upload;

  it.each([true, {}, { staticDir: '' }])(
    'stores files in files/<slug>, which apps already ignore, for upload: %j',
    (value) => {
      expect(upload(value)).toMatchObject({ staticDir: 'files/pins' });
    },
  );

  it('keeps a staticDir the collection sets', () => {
    expect(upload({ staticDir: 'media', mimeTypes: ['image/*'] })).toMatchObject({
      staticDir: 'media',
      mimeTypes: ['image/*'],
    });
  });

  it.each([true, { handlers: [vi.fn()] }])(
    'ends the handlers with the missing-file handler, for upload: %j',
    (value) => {
      const { handlers } = upload(value) as {
        handlers: Parameters<typeof isMissingFileHandler>[0][];
      };

      expect(handlers).toHaveLength(value === true ? 1 : 2);
      expect(handlers.map(isMissingFileHandler)).toEqual(value === true ? [true] : [false, true]);
    },
  );

  it('leaves collections without uploads alone', () => {
    expect(upload(undefined)).toBeUndefined();
    expect(upload(false)).toBe(false);
  });
});

describe('sanitizeCollection query presets', () => {
  it('warns once per collection that turns on query presets, and never for the others', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const build = (slug: string, enableQueryPresets?: boolean) =>
      sanitizeCollection({ slug, enableQueryPresets, fields: [] }, vi.fn(), {
        resolveFrogBot: vi.fn(),
      });

    build('presetTasks', true);
    build('presetTasks', true);
    build('plainTasks');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[frogbot] Collection 'presetTasks' sets enableQueryPresets. FrogBot views don't support query presets: they show on the list view only and don't save its sort.",
    );

    warn.mockRestore();
  });
});

describe('sanitizeCollection admin', () => {
  it("rejects Payload's defaultDocumentLayout and points to admin.views", () => {
    const collection = {
      slug: 'posts',
      admin: { defaultDocumentLayout: 'grid' },
      fields: [],
    } as unknown as CollectionConfig;

    expect(() => sanitizeCollection(collection, vi.fn(), { resolveFrogBot: vi.fn() })).toThrow(
      "[frogbot] Collection 'posts' admin.defaultDocumentLayout isn't a FrogBot option: the first entry in admin.views is the default view, so list a gallery view first for a grid. See https://docs.frogbot.ai/admin/collection-gallery.",
    );
  });
});

describe('sanitizeCollection admin icon', () => {
  it("rejects Payload's admin.components.Icon and points to admin.icon", () => {
    const collection = {
      slug: 'posts',
      admin: { components: { Icon: './Icon#Icon' } },
      fields: [],
    } as unknown as CollectionConfig;

    expect(() => sanitizeCollection(collection, vi.fn(), { resolveFrogBot: vi.fn() })).toThrow(
      "[frogbot] Collection 'posts' admin.components.Icon isn't a FrogBot option: set admin.icon to a built-in icon name or a component path. See https://docs.frogbot.ai/admin/admin-navigation#collection-icons-and-placement.",
    );
  });
});
