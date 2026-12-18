import type {
  DriveBrowseResult,
  DriveClientConfig,
  DriveEntry,
  DriveItem,
  DriveLevel,
  DriveMovePreview,
  DriveSharing,
  DriveTypeFilter,
  DriveView,
} from '../types.js';

/** What the Drive page lists: a folder (the root when `folder` is unset), a view, a type filter, or a search. */
export type DriveLocation = {
  folder?: string;
  view?: DriveView;
  type?: DriveTypeFilter;
  q?: string;
  sort?: 'name' | '-name' | 'updatedAt' | '-updatedAt';
};

/** A person Drive can share with, labelled by their name or email, or "Unknown" once deleted. */
export type DrivePerson = { id: string | number; label: string };

/** Who an item is shared with, each person labelled. */
export type DriveSharedWith = {
  viewers: DrivePerson[];
  editors: DrivePerson[];
  everyone: DriveLevel | null;
};

/** Stored artifact payload loaded when an artifact opens in Drive's side panel. */
export type DriveArtifactData = {
  kind: string;
  content: unknown;
  revision: number;
  updatedBy: 'agent' | 'person';
  chat?: string | number | null;
};

/** A file, folder or artifact with the details the panel shows. */
export type DriveDetails = DriveEntry & {
  url?: string | null;
  /** Who it is shared with. */
  sharing: DriveSharedWith;
  /** The owner's name or email, when the person may see it. */
  ownerLabel?: string;
  createdAt?: string;
  /** Live artifact fields when `kind === 'artifact'`. */
  artifact?: DriveArtifactData;
  /**
   * The sharing it takes from the folders above it, the nearest first, as far up as the person
   * can open: a folder's sharing reaches everything inside it.
   */
  inherited?: DriveInheritedSharing[];
};

/** The sharing a folder passes to everything inside it; its owner is listed as an editor. */
export type DriveInheritedSharing = {
  folder: { id: string | number; name: string };
  sharing: DriveSharedWith;
};

const INHERITED_DEPTH = 20;

/** What an upload answers: the new file, and the file it duplicates, if any. */
export type DriveUploaded = {
  entry: DriveEntry;
  duplicateOf?: { id: string | number; filename: string };
};

/** Everything the Drive page does, so it runs against any FrogBot server, in any frontend. */
export type DriveAdapter = {
  config: () => Promise<DriveClientConfig>;
  browse: (
    location: DriveLocation & { cursor?: string; kind?: DriveItem['kind'] },
    signal?: AbortSignal,
  ) => Promise<DriveBrowseResult>;
  details: (item: DriveItem, signal?: AbortSignal) => Promise<DriveDetails>;
  download: (item: DriveItem, signal?: AbortSignal) => Promise<Blob>;
  createFolder: (name: string, parent: string | undefined) => Promise<DriveEntry>;
  /** Creates a standalone artifact (e.g. Slides, Document, Page) directly in Drive. */
  createArtifact?: (input: {
    kind: string;
    title?: string;
    folder?: string | null;
  }) => Promise<DriveEntry>;
  /** Saves an edited artifact's content with optimistic revision locking. */
  saveArtifact?: (
    id: string | number,
    input: { content: unknown; revision: number },
  ) => Promise<{ revision: number; content: unknown }>;
  /** Files an existing chat artifact into a Drive folder in place. */
  fileArtifact?: (id: string | number, folder: string | null) => Promise<DriveEntry>;
  upload: (
    file: File,
    parent: string | undefined,
    onProgress?: (loaded: number, total: number) => void,
  ) => Promise<DriveUploaded>;
  rename: (item: DriveItem, name: string) => Promise<void>;
  move: (items: DriveItem[], to: string | null) => Promise<void>;
  movePreview: (items: DriveItem[], to: string | null) => Promise<DriveMovePreview>;
  trash: (items: DriveItem[]) => Promise<void>;
  remove: (items: DriveItem[]) => Promise<void>;
  restore: (items: DriveItem[]) => Promise<void>;
  share: (item: DriveItem, sharing: DriveSharing) => Promise<DriveSharing>;
  mark: (item: DriveItem, mark: { starred?: boolean; opened?: true }) => Promise<void>;
  people: (query: string, signal?: AbortSignal) => Promise<DrivePerson[]>;
  /** Where Drive keeps each person's layout and panel tab. Without it, Drive opens on its defaults. */
  preferences?: {
    get: (key: string) => Promise<unknown>;
    set: (key: string, value: unknown) => Promise<void>;
  };
};

/** A failed Drive request, with the server's Problem title. */
export class DriveRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'DriveRequestError';
    this.status = status;
    this.code = code;
  }
}

type Json = Record<string, unknown>;

function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function problem(response: Response): Promise<DriveRequestError> {
  const body: unknown = await response.json().catch(() => undefined);
  const json = isJson(body) ? body : {};
  const errors = Array.isArray(json.errors) ? json.errors : [];
  const first = isJson(errors[0]) ? errors[0] : {};
  const title =
    (typeof json.title === 'string' && json.title) ||
    (typeof first.message === 'string' && first.message) ||
    `Request failed (${response.status})`;

  return new DriveRequestError(
    response.status,
    title,
    typeof json.code === 'string' ? json.code : undefined,
  );
}

function person(value: unknown): DrivePerson | undefined {
  if (typeof value === 'string' || typeof value === 'number') {
    return { id: value, label: 'Unknown' };
  }

  if (!isJson(value) || (typeof value.id !== 'string' && typeof value.id !== 'number')) {
    return undefined;
  }

  const label = [value.name, value.email].find((text) => typeof text === 'string' && text);

  return { id: value.id, label: typeof label === 'string' ? label : 'Unknown' };
}

function people(value: unknown): DrivePerson[] {
  return Array.isArray(value)
    ? value.map(person).filter((found): found is DrivePerson => found !== undefined)
    : [];
}

function sharedWith(doc: Json): DriveSharedWith {
  return {
    viewers: people(doc.viewers),
    editors: people(doc.editors),
    everyone: doc.everyone === 'view' || doc.everyone === 'edit' ? doc.everyone : null,
  };
}

function toEntry(kind: DriveItem['kind'], doc: Json, folderField: string): DriveEntry {
  const parent = doc[folderField];
  const rawName = kind === 'artifact' ? doc.title : (doc.name ?? doc.filename);
  const chat = doc.chat;

  return {
    kind,
    id: doc.id as string | number,
    name: String(rawName ?? '').trim() || (kind === 'artifact' ? 'Untitled' : ''),
    mimeType: typeof doc.mimeType === 'string' ? doc.mimeType : null,
    filesize: typeof doc.filesize === 'number' ? doc.filesize : null,
    ...(typeof doc.url === 'string' ? { url: doc.url } : {}),
    ...(kind === 'artifact'
      ? {
          artifactKind: typeof doc.kind === 'string' ? doc.kind : null,
          artifactChat: (isJson(chat) ? chat.id : (chat ?? null)) as string | number | null,
        }
      : {}),
    owner: (isJson(doc.owner) ? doc.owner.id : doc.owner) as string | number | null,
    parent: (isJson(parent) ? parent.id : (parent ?? null)) as string | number | null,
    updatedAt: String(doc.updatedAt ?? ''),
    deletedAt: typeof doc.deletedAt === 'string' ? doc.deletedAt : null,
  };
}

/**
 * The `DriveAdapter` over FrogBot's REST API at `apiRoute` (default `/api`), signed in with the
 * browser's session cookie unless `fetch` adds credentials of its own.
 */
export function createRestDriveAdapter({
  apiRoute = '/api',
  fetch: fetcher = (input, init) => globalThis.fetch(input, { credentials: 'include', ...init }),
}: {
  apiRoute?: string;
  fetch?: typeof fetch;
} = {}): DriveAdapter {
  const base = apiRoute.replace(/\/$/, '');
  let configured: Promise<DriveClientConfig> | undefined;

  const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const response = await fetcher(`${base}${path}`, {
      ...init,
      headers: {
        ...(init?.body && !(init.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...init?.headers,
      },
    });

    if (!response.ok) throw await problem(response);

    return (await response.json()) as T;
  };

  const post = <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) });

  const config = () => {
    configured ??= request<DriveClientConfig>('/drive/config').catch((error: unknown) => {
      configured = undefined;
      throw error;
    });

    return configured;
  };

  const collection = async (kind: DriveItem['kind']) => {
    const { artifactsSlug, filesSlug, foldersSlug } = await config();

    if (kind === 'folder') return encodeURIComponent(foldersSlug);

    if (kind === 'artifact') {
      if (!artifactsSlug) throw new DriveRequestError(400, 'Artifacts are not enabled.');

      return encodeURIComponent(artifactsSlug);
    }

    return encodeURIComponent(filesSlug);
  };

  const doc = async (item: DriveItem, signal?: AbortSignal, depth = 0) =>
    request<Json>(
      `/${await collection(item.kind)}/${encodeURIComponent(String(item.id))}?depth=${depth}&trash=true`,
      { signal },
    );

  const preference = (key: string) => `${base}/payload-preferences/${encodeURIComponent(key)}`;

  return {
    config,
    preferences: {
      get: async (key) => {
        const response = await fetcher(preference(key));

        return response.ok ? ((await response.json()) as { value?: unknown }).value : undefined;
      },
      set: async (key, value) => {
        await fetcher(preference(key), {
          body: JSON.stringify({ value }),
          headers: { 'Content-Type': 'application/json' },
          method: 'POST',
        });
      },
    },
    browse: ({ cursor, folder, kind, q, sort, type, view }, signal) => {
      const params = new URLSearchParams();

      if (kind) params.set('kind', kind);
      if (folder) params.set('folder', folder);
      if (view) params.set('view', view);
      if (type && type !== 'all') params.set('type', type);
      if (q) params.set('q', q);
      if (sort) params.set('sort', sort);
      if (cursor) params.set('cursor', cursor);

      return request<DriveBrowseResult>(`/drive/browse?${params}`, { signal });
    },
    details: async (item, signal) => {
      const [{ folderField }, found] = await Promise.all([config(), doc(item, signal, 1)]);
      const owner = isJson(found.owner) ? found.owner : undefined;
      const ownerLabel = owner ? (owner.name ?? owner.email) : undefined;
      const entry = toEntry(item.kind, found, folderField);
      const inherited: DriveInheritedSharing[] = [];
      const seen = new Set<string>(item.kind === 'folder' ? [String(item.id)] : []);
      let parent = entry.parent;

      for (
        let depth = 0;
        parent !== null && parent !== undefined && depth < INHERITED_DEPTH;
        depth += 1
      ) {
        if (seen.has(String(parent))) break;

        seen.add(String(parent));

        const above = await doc({ kind: 'folder', id: parent }, signal, 1).catch(
          (error: unknown) => {
            if (error instanceof DriveRequestError) return undefined;

            throw error;
          },
        );

        if (!above) break;

        const folder = toEntry('folder', above, folderField);
        const sharing = sharedWith(above);
        const folderOwner = person(above.owner);

        if (folderOwner && String(folderOwner.id) !== String(entry.owner)) {
          sharing.editors = [folderOwner, ...sharing.editors];
        }

        if (sharing.viewers.length > 0 || sharing.editors.length > 0 || sharing.everyone) {
          inherited.push({ folder: { id: folder.id, name: folder.name }, sharing });
        }

        parent = folder.parent;
      }

      return {
        ...entry,
        ...(typeof ownerLabel === 'string' ? { ownerLabel } : {}),
        url: typeof found.url === 'string' ? found.url : null,
        sharing: sharedWith(found),
        ...(item.kind === 'artifact'
          ? {
              artifact: {
                kind: typeof found.kind === 'string' ? found.kind : 'document',
                content: found.content,
                revision: typeof found.revision === 'number' ? found.revision : 1,
                updatedBy: found.updatedBy === 'agent' ? 'agent' : 'person',
                chat: entry.artifactChat ?? null,
              },
            }
          : {}),
        ...(typeof found.createdAt === 'string' ? { createdAt: found.createdAt } : {}),
        ...(inherited.length > 0 ? { inherited } : {}),
      };
    },
    download: async (item, signal) => {
      const found = await doc(item, signal);

      if (typeof found.url !== 'string') {
        throw new DriveRequestError(404, 'This file has no stored copy.');
      }

      const response = await fetcher(found.url, { signal });

      if (!response.ok) throw await problem(response);

      return response.blob();
    },
    createFolder: async (name, parent) => {
      const { folderField } = await config();
      const { doc: created } = await post<{ doc: Json }>(`/${await collection('folder')}`, {
        name,
        ...(parent ? { [folderField]: parent } : {}),
      });

      return toEntry('folder', created, folderField);
    },
    createArtifact: async ({ kind, title, folder }) => {
      const { entry } = await post<{ entry: DriveEntry }>('/drive/artifacts', {
        kind,
        ...(title ? { title } : {}),
        ...(folder !== undefined ? { folder } : {}),
      });

      return entry;
    },
    saveArtifact: async (id, { content, revision }) => {
      const { doc: updated } = await request<{ doc: Json }>(
        `/${await collection('artifact')}/${encodeURIComponent(String(id))}?depth=0`,
        {
          method: 'PATCH',
          body: JSON.stringify({ content, revision }),
        },
      );

      return {
        revision: typeof updated.revision === 'number' ? updated.revision : revision + 1,
        content: updated.content,
      };
    },
    fileArtifact: async (id, folder) => {
      const { entry } = await post<{ entry: DriveEntry }>('/drive/artifacts/file', {
        id,
        folder,
      });

      return entry;
    },
    upload: async (file, parent, onProgress) => {
      const { folderField } = await config();
      const url = `${base}/${await collection('file')}`;
      const body = new FormData();

      body.append('file', file);
      body.append('_payload', JSON.stringify(parent ? { [folderField]: parent } : {}));

      const json = await new Promise<Json>((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.open('POST', url);
        xhr.withCredentials = true;
        xhr.responseType = 'json';
        xhr.upload.onprogress = (event) => onProgress?.(event.loaded, event.total || file.size);
        xhr.onerror = () => reject(new DriveRequestError(0, 'The upload was interrupted.'));

        xhr.onload = () => {
          const response = isJson(xhr.response) ? xhr.response : {};

          if (xhr.status >= 200 && xhr.status < 300) resolve(response);
          else {
            void problem(new Response(JSON.stringify(response), { status: xhr.status })).then(
              reject,
            );
          }
        };

        xhr.send(body);
      });

      const created = isJson(json.doc) ? json.doc : {};
      const duplicate = isJson(created.duplicateOf) ? created.duplicateOf : undefined;

      return {
        entry: toEntry('file', created, folderField),
        ...(duplicate
          ? {
              duplicateOf: {
                id: duplicate.id as string | number,
                filename: String(duplicate.filename ?? ''),
              },
            }
          : {}),
      };
    },
    rename: async (item, name) => {
      await post('/drive/rename', { item, name });
    },
    move: async (items, to) => {
      await post('/drive/move', { items, to });
    },
    movePreview: (items, to) => post<DriveMovePreview>('/drive/move-preview', { items, to }),
    trash: async (items) => {
      await post('/drive/purge', { items, mode: 'trash' });
    },
    remove: async (items) => {
      await post('/drive/purge', { items, mode: 'delete' });
    },
    restore: async (items) => {
      await post('/drive/restore', { items });
    },
    share: async (item, { viewers, editors, everyone }) => {
      const saved = await post<DriveSharing>('/drive/share', { item, viewers, editors, everyone });

      return { viewers: saved.viewers, editors: saved.editors, everyone: saved.everyone };
    },
    mark: async (item, mark) => {
      await post('/drive/mark', { item, ...mark });
    },
    people: async (query, signal) => {
      const { usersSlug } = await config();
      const params = new URLSearchParams({ limit: '8', depth: '0' });

      if (query) params.set('where[email][like]', query);

      const { docs } = await request<{ docs: Json[] }>(
        `/${encodeURIComponent(usersSlug)}?${params}`,
        { signal },
      );

      return docs.map((person) => ({
        id: person.id as string | number,
        label: String(person.name ?? person.email ?? person.id),
      }));
    },
  };
}
