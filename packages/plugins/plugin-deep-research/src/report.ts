import type { FrogBotRequest } from 'frogbot';

/** The folder field the files collection files into, and the folders collection it points at. */
export type FileStore = { files: string; folders: string; folderField: string };

/** The report's file name: its title, made safe for a file system, as `<title>.md`. */
export function fileName(title: string): string {
  const base = [...title]
    .map((character) => (character < ' ' || '\\/:*?"<>|'.includes(character) ? ' ' : character))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  return `${base || 'Research report'}.md`;
}

async function folderID(req: FrogBotRequest, store: FileStore, name: string) {
  const found = await req.frogbot.find({
    collection: store.folders,
    where: { name: { equals: name } },
    limit: 1,
    depth: 0,
    overrideAccess: false,
    req,
  });

  const existing = found.docs[0];
  if (existing) return existing.id;

  const created = await req.frogbot.create({
    collection: store.folders,
    data: { name },
    overrideAccess: false,
    req,
  });

  return created.id;
}

/** Saves the report as a markdown file in the named folder, creating the folder if it's missing. */
export async function saveReport({
  folder,
  markdown,
  req,
  store,
  title,
}: {
  folder: string;
  markdown: string;
  req: FrogBotRequest;
  store: FileStore;
  title: string;
}): Promise<number | string> {
  const data = Buffer.from(markdown, 'utf8');
  const doc = await req.frogbot.create({
    collection: store.files,
    data: { [store.folderField]: await folderID(req, store, folder) },
    file: { data, mimetype: 'text/markdown', name: fileName(title), size: data.byteLength },
    overrideAccess: false,
    req,
  });

  return doc.id;
}
