import type { FrogBot } from 'frogbot';
import { getFrogBotPayload } from 'frogbot/test';

import { alwaysResaves, suites, type SuiteSlug } from './shared.js';

type Id = number | string;

type Doc = Record<string, unknown> & { id: Id; seq: number };

type Locale = 'de' | 'en';

type Save = {
  seq: number;
  data: Record<string, unknown>;
  autosave?: boolean;
  draft?: boolean;
  locale?: Locale;
  under?: null | number;
};

const locales = ['en', 'de'] as const;

/** Makes every edit in two collections: one with FrogBot's plugin, one whose saves always save the pages below again. */
export function createTwinTrees(frogbot: FrogBot, suite: SuiteSlug) {
  const { breadcrumbs, drafts, parent } = suites[suite];
  const slugs = [suite, alwaysResaves(suite)];
  const ids = new Map(slugs.map((slug) => [slug, new Map<number, Id>()]));
  const payload = getFrogBotPayload(frogbot);
  const idOf = (slug: string, seq: number) => ids.get(slug)!.get(seq)!;

  const inBoth = async (edit: (slug: string) => Promise<unknown>) => {
    const outcomes: string[] = [];

    for (const slug of slugs) {
      outcomes.push(
        await edit(slug).then(
          () => 'saved',
          (error: Error) => error.message,
        ),
      );
    }

    return outcomes;
  };

  const withParent = (slug: string, under?: null | number) =>
    under === undefined ? {} : { [parent]: under === null ? null : idOf(slug, under) };

  const create = ({ seq, data, draft, locale, under }: Save) =>
    inBoth(async (slug) => {
      const { id } = await payload.create({
        collection: slug,
        data: { seq, ...data, ...withParent(slug, under) },
        draft,
        locale,
        depth: 0,
        overrideAccess: true,
      });

      ids.get(slug)!.set(seq, id);
    });

  const save = ({ seq, data, under, ...options }: Save) =>
    inBoth((slug) =>
      payload.update({
        id: idOf(slug, seq),
        collection: slug,
        data: { ...data, ...withParent(slug, under) },
        depth: 0,
        overrideAccess: true,
        ...options,
      } as never),
    );

  const restoreFirst = (seq: number) =>
    inBoth(async (slug) => {
      const { docs } = await payload.findVersions({
        collection: slug as never,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        sort: 'createdAt',
        where: { parent: { equals: idOf(slug, seq) } },
      });

      await payload.restoreVersion({
        id: docs[0].id,
        collection: slug,
        depth: 0,
        overrideAccess: true,
      });
    });

  const writeBehind = (seq: number, data: Record<string, unknown>) =>
    inBoth((slug) =>
      payload.db.updateOne({
        collection: slug,
        data,
        locale: 'en',
        where: {
          id: { equals: idOf(slug, seq) },
          ...(drafts && { _status: { equals: 'published' } }),
        },
      }),
    );

  const read = async (slug: string) => {
    const seqs = new Map([...ids.get(slug)!].map(([seq, id]) => [id, seq]));
    const rows: Record<string, { parent?: number; trail?: string[] }> = {};

    for (const locale of locales) {
      for (const draft of drafts ? [false, true] : [false]) {
        const { docs } = await payload.find({
          collection: slug,
          depth: 0,
          draft,
          fallbackLocale: false,
          limit: 0,
          locale,
          overrideAccess: true,
          sort: 'seq',
        } as never);

        for (const doc of docs as unknown as Doc[]) {
          if (drafts && !draft && doc._status !== 'published') continue;

          rows[`${doc.seq} ${locale}${draft ? ' draft' : ''}`] = {
            parent: seqs.get(doc[parent] as Id),
            trail: (doc[breadcrumbs] as Doc[] | undefined)?.map(
              ({ doc: id, label, url }) => `${seqs.get(id as Id)} ${label} ${url}`,
            ),
          };
        }
      }
    }

    return rows;
  };

  const readTrail = async (
    seq: number,
    { draft, locale = 'en' }: { draft?: boolean; locale?: Locale } = {},
  ) => {
    const { [breadcrumbs]: trail } = (await payload.findByID({
      id: idOf(suite, seq),
      collection: suite,
      depth: 0,
      draft,
      fallbackLocale: false,
      locale,
      overrideAccess: true,
    })) as unknown as Doc;

    return ((trail ?? []) as Doc[]).map(({ label }) => label).join(' / ');
  };

  const readParents = async () => {
    const rows = await read(suite);

    return [...ids.get(suite)!.keys()].map(
      (seq) => rows[`${seq} en${drafts ? ' draft' : ''}`].parent ?? null,
    );
  };

  const countUpdates = async (slug: string, edit: () => Promise<unknown>) => {
    const marks = async () => {
      const { docs } = await payload.find({
        collection: slug,
        depth: 0,
        limit: 0,
        overrideAccess: true,
      });

      return new Map(
        (docs as unknown as { id: Id; updatedAt: string }[]).map((doc) => [doc.id, doc.updatedAt]),
      );
    };

    const before = await marks();

    await edit();

    const after = await marks();

    return [...after].filter(([id, updatedAt]) => before.get(id) !== updatedAt).length;
  };

  return {
    countUpdates,
    create,
    readParents,
    readTrail,
    restoreFirst,
    save,
    writeBehind,
    readTwins: async () => ({ frogbot: await read(slugs[0]), always: await read(slugs[1]) }),
  };
}
