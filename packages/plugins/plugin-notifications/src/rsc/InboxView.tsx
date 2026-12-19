import { DefaultTemplate, getPreferences, upsertPreferences } from '@frogbotai/ui/admin/rsc';
import { attachRegisteredFrogBot } from 'frogbot/internal';
import type { AdminViewServerProps } from 'payload';

import { Inbox, type InboxItem } from '../client/Inbox.js';
import {
  INBOX_LIMIT,
  INBOX_MAX,
  INBOX_PREFERENCE_KEY,
  inboxLimit,
  notificationsCustomKey,
} from '../shared.js';
import type { NotificationsConfig } from '../types.js';

type InboxFilter = 'all' | 'unread';

type InboxPreference = { filter?: InboxFilter };

function toFilter(value: unknown): InboxFilter | undefined {
  return value === 'all' || value === 'unread' ? value : undefined;
}

async function resolveFilter(
  req: AdminViewServerProps['initPageResult']['req'],
  asked: InboxFilter | undefined,
): Promise<InboxFilter> {
  if (!req.user) return asked ?? 'all';

  const saved = await getPreferences<InboxPreference>(
    INBOX_PREFERENCE_KEY,
    req.payload,
    req.user.id,
    req.user.collection,
  );

  const last = toFilter(saved?.value?.filter);

  if (!asked) return last ?? 'all';
  if (asked !== last) {
    await upsertPreferences<InboxPreference>({
      key: INBOX_PREFERENCE_KEY,
      req,
      value: { filter: asked },
    });
  }

  return asked;
}

function param(value: unknown): string | undefined {
  return typeof value === 'string' ? value : Array.isArray(value) ? String(value[0]) : undefined;
}

/**
 * The inbox at `/admin/notifications`: the signed-in user's notifications, newest first, read with
 * their own access. `?filter=unread` shows unread ones only, and `?limit=` how many. With no
 * `?filter=`, it opens on the tab the user last picked.
 */
export async function InboxView(props: AdminViewServerProps) {
  const { initPageResult, params, payload, searchParams } = props;
  const { req } = initPageResult;
  const options = payload.config.custom?.[notificationsCustomKey] as
    NotificationsConfig | undefined;

  const filter = await resolveFilter(req, toFilter(param(searchParams?.filter)));
  const limit = inboxLimit(param(searchParams?.limit));
  const slug = options && req.user?.collection === options.userSlug ? options.slug : undefined;
  const mine = { user: { equals: req.user?.id } };
  const unreadOnly = { readAt: { exists: false } };

  const [page, unread] = slug
    ? await Promise.all([
        payload
          .find({
            collection: slug,
            depth: 0,
            limit,
            overrideAccess: false,
            req,
            sort: '-createdAt',
            where: filter === 'unread' ? { and: [mine, unreadOnly] } : mine,
          })
          .catch(() => ({ docs: [], hasNextPage: false })),
        payload
          .count({
            collection: slug,
            overrideAccess: false,
            req,
            where: { and: [mine, unreadOnly] },
          })
          .then((result) => result.totalDocs)
          .catch(() => 0),
      ])
    : [{ docs: [], hasNextPage: false }, 0];

  const items: InboxItem[] = page.docs.map((doc) => ({
    createdAt: String(doc.createdAt),
    excerpt: doc.excerpt as InboxItem['excerpt'],
    id: doc.id,
    link: doc.link as InboxItem['link'],
    readAt: doc.readAt as InboxItem['readAt'],
    title: String(doc.title),
  }));

  return (
    <DefaultTemplate
      i18n={req.i18n}
      locale={initPageResult.locale}
      params={params}
      permissions={initPageResult.permissions}
      req={attachRegisteredFrogBot(req)}
      searchParams={searchParams}
      user={req.user ?? undefined}
      viewActions={payload.config.admin.components?.actions}
      visibleEntities={initPageResult.visibleEntities}
    >
      <div className="fb-inbox-view">
        <Inbox
          filter={filter}
          items={items}
          more={
            page.hasNextPage && limit < INBOX_MAX
              ? Math.min(INBOX_MAX, limit + INBOX_LIMIT)
              : undefined
          }
          slug={options?.slug ?? ''}
          unread={unread}
        />
      </div>
    </DefaultTemplate>
  );
}
