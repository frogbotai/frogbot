import {
  commitTransaction,
  executeAccess,
  type FlattenedField,
  formatAdminURL,
  type FrogBotRequest,
  getCollectionInputSchema,
  initTransaction,
  isolateObjectProperty,
  killTransaction,
  parseCookies,
  readStoredBytes,
  traverseFields,
} from 'frogbot';

/** What a content snapshot reads about the pages collection. */
export function pageSchema(req: FrogBotRequest) {
  const { config } = req.frogbot.collections.pages;

  return {
    flattened: config.flattenedFields.map((field: FlattenedField) => `${field.name}:${field.type}`),
    drafts: Boolean(config.versions?.drafts),
    labels: config.labels,
    upload: (req.frogbot.collections.media.config.upload || undefined)?.staticDir,
    pageUpload: req.frogbot.collections.pages.config.upload,
    pageAuth: req.frogbot.collections.pages.config.auth,
    readAccess: typeof config.access.read,
    api: req.frogbot.config.routes.api,
    admin: req.frogbot.config.routes.admin,
    cookiePrefix: req.frogbot.config.cookiePrefix,
    serverURL: req.frogbot.config.serverURL,
    custom: req.frogbot.config.custom,
    blocks: req.frogbot.config.blocks.map((block) => block.slug),
  };
}

/** Every field path in the pages collection, block references included. */
export function fieldPaths(req: FrogBotRequest): string[] {
  const paths: string[] = [];

  traverseFields({
    config: req.frogbot.config,
    fields: req.frogbot.collections.pages.config.fields,
    callback: ({ field, parentPath }) => {
      if ('name' in field && field.name) paths.push(`${parentPath}${field.name}:${field.type}`);
    },
  });

  return paths;
}

export function pageInputSchema(req: FrogBotRequest) {
  return getCollectionInputSchema({ collectionSlug: 'pages', req });
}

export async function readMedia(req: FrogBotRequest, id: number | string): Promise<string> {
  const doc = await req.frogbot.findByID({ collection: 'media', id, req });
  const bytes = await readStoredBytes({
    req,
    collection: 'media',
    doc: { id: doc.id, filename: String(doc.filename), filesize: doc.filesize },
    label: String(doc.filename),
    maxBytes: 1024,
  });

  return bytes.toString('utf8');
}

/** Creates one order per total in one transaction: all or none. */
export async function placeOrders(req: FrogBotRequest, totals: number[]): Promise<boolean> {
  const owns = await initTransaction(req);

  try {
    for (const total of totals) {
      await req.frogbot.create({ collection: 'orders', data: { total }, req });
    }

    if (owns) await commitTransaction(req);
  } catch (error) {
    if (owns) await killTransaction(req);

    throw error;
  }

  return owns;
}

export function canUpdatePage(req: FrogBotRequest, id: number | string) {
  const { access } = req.frogbot.collections.pages.config;

  return executeAccess({ req, id, slug: 'pages', disableErrors: true }, access.update);
}

export function signInLinks(req: FrogBotRequest) {
  const { routes, serverURL, cookiePrefix } = req.frogbot.config;

  return {
    token: parseCookies(req.headers).get(`${cookiePrefix}-token`),
    account: formatAdminURL({ adminRoute: routes.admin, path: '/account', serverURL }),
    api: formatAdminURL({ apiRoute: routes.api, path: '/pages', serverURL }),
  };
}

/** A copy of `req` whose `transactionID` changes don't reach the original. */
export function outsideTransaction(req: FrogBotRequest): FrogBotRequest {
  return isolateObjectProperty(req, 'transactionID');
}
