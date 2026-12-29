import type { FrogBotRequest } from 'frogbot';

import { notificationsCustomKey } from './shared.js';
import type { NotificationDoc, NotificationsConfig, NotifyInput } from './types.js';

/** The plugin's config from the request's app config, or `undefined` when it isn't installed. */
export function notificationsConfig(req: FrogBotRequest): NotificationsConfig | undefined {
  return req.frogbot.config.custom[notificationsCustomKey] as NotificationsConfig | undefined;
}

/**
 * Sends `input.user` an in-app notification: it shows in their bell and inbox. Call it from any
 * hook, endpoint or job with that call's `req`, so it joins the same transaction. Fields added to
 * the collection with `overrides.fields` are stored too. Access is not checked: this is trusted
 * server code deciding who to tell.
 */
export async function notify(req: FrogBotRequest, input: NotifyInput): Promise<NotificationDoc> {
  const config = notificationsConfig(req);

  if (!config) {
    throw new Error('[plugin-notifications] Add notificationsPlugin() to plugins to use notify().');
  }

  const { title } = input;

  if (!title.trim()) throw new Error('[plugin-notifications] notify() needs a title.');

  const doc = await req.frogbot.create({
    collection: config.slug,
    data: input,
    depth: 0,
    overrideAccess: true,
    req,
  });

  return doc as NotificationDoc;
}
