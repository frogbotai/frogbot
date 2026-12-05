import type { ChatPlatformAdapter } from '../adapter.js';
import type { ArtifactPanelContext, ArtifactSaveStatus, StoredArtifact } from './types.js';

/** A person's edit saves after this long without another edit. */
export const ARTIFACT_AUTOSAVE_MS = 1000;

/** A save that failed, such as while offline, is tried again after this long. */
export const ARTIFACT_RETRY_MS = 5000;

export const ARTIFACT_RETRY_NOTICE = "Your edit couldn't be saved. Retrying…";

export const ARTIFACT_CONFLICT_NOTICE =
  "The agent saved a newer version, so your last edit wasn't saved.";

export const ARTIFACT_PERSON_CONFLICT_NOTICE =
  "Someone saved a newer version, so your last edit wasn't saved.";

/** One artifact in the panel: the server's copy, the content shown, and whether it is saving or streaming. */
export type ArtifactState = {
  record?: StoredArtifact;
  content?: unknown;
  /** The agent is writing it now; the content is partial and read-only. */
  streaming: boolean;
  /** The person changed it since the last save. */
  dirty: boolean;
  /** The person's edit is being sent. */
  saving: boolean;
  /** The last save of the person's edit failed; it is tried again. */
  saveFailed?: boolean;
  /** A save of the person's edit went through since the panel opened it. */
  saved?: boolean;
  /** The turn stopped while the agent was writing it, so its write never finished. */
  stopped?: boolean;
  failed: boolean;
  notice?: string;
  /** The person's edit a conflict replaced, so they can copy it back. */
  lostEdit?: unknown;
  context?: ArtifactPanelContext;
};

/** What a finished agent write saved, from its tool result. */
export type ArtifactWrite = Pick<StoredArtifact, 'id' | 'kind' | 'title' | 'revision'>;

type Listener = () => void;

const EMPTY: ArtifactState = { streaming: false, dirty: false, saving: false, failed: false };

/** Where the person's edits to an artifact stand. */
export function artifactSaveStatus(state: ArtifactState): ArtifactSaveStatus {
  if (state.streaming) return 'idle';
  if (state.saving) return 'saving';
  if (state.saveFailed) return 'error';
  if (state.dirty) return 'unsaved';

  return state.saved ? 'saved' : 'idle';
}

/**
 * Holds the chat's artifacts by id, outside React, so a keystroke re-renders only what shows that
 * artifact. A streaming create is held under `call:<toolCallId>` until its result names the id.
 */
export function createArtifactStore(adapter: ChatPlatformAdapter) {
  const states = new Map<string, ArtifactState>();
  const listeners = new Set<Listener>();
  const loading = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const saving = new Map<string, Promise<void>>();
  const aliases = new Map<string, string>();
  const edits = new Map<string, number>();

  const resolve = (key: string) => aliases.get(key) ?? key;

  const get = (key: string): ArtifactState => states.get(resolve(key)) ?? EMPTY;

  const set = (key: string, change: Partial<ArtifactState>) => {
    const id = resolve(key);

    states.set(id, { ...get(id), ...change });
    listeners.forEach((listener) => listener());
  };

  const load = (key: string, { force = false } = {}) => {
    const id = resolve(key);

    if (!adapter.readArtifact || id.startsWith('call:') || loading.has(id)) return;

    if (!force && get(id).record) return;

    loading.add(id);

    void adapter
      .readArtifact(id, { signal: new AbortController().signal })
      .then((record) => {
        const current = get(id);

        set(id, {
          record: newer(record, current.record),
          failed: false,
          ...(current.dirty || (current.streaming && current.content !== undefined)
            ? {}
            : { content: record.content }),
        });
      })
      .catch(() => set(id, { failed: true }))
      .finally(() => loading.delete(id));
  };

  const save = (key: string): Promise<void> => {
    const id = resolve(key);
    const state = get(id);

    clearTimeout(timers.get(id));
    timers.delete(id);

    const pending = saving.get(id);

    if (pending) return pending;

    if (!adapter.saveArtifact || !state.record || !state.dirty || state.streaming) {
      return Promise.resolve();
    }

    set(id, { saving: true });

    const run = send(id, state.record, state.content).finally(() => saving.delete(id));

    saving.set(id, run);

    return run;
  };

  const send = async (id: string, base: StoredArtifact, sent: unknown) => {
    const sentEdit = edits.get(id) ?? 0;

    try {
      const result = await adapter.saveArtifact!(base.id, {
        content: sent,
        revision: base.revision,
      });

      const latest = get(id);

      if ('saved' in result) {
        const record = newer(result.saved, latest.record);
        const dirty = !latest.streaming && (edits.get(id) ?? 0) !== sentEdit;

        set(id, {
          record,
          dirty,
          saving: false,
          saveFailed: false,
          saved: true,
          notice: undefined,
          ...(dirty || latest.streaming ? {} : { content: record.content }),
        });
      } else {
        const { currentRevision, latestContent, updatedBy } = result.conflict;
        const record = newer(
          { ...base, revision: currentRevision, updatedBy, content: latestContent },
          latest.record,
        );

        set(
          id,
          latest.streaming
            ? { record, saving: false, saveFailed: false }
            : {
                record,
                content: record.content,
                dirty: false,
                saving: false,
                saveFailed: false,
                notice:
                  updatedBy === 'agent'
                    ? ARTIFACT_CONFLICT_NOTICE
                    : ARTIFACT_PERSON_CONFLICT_NOTICE,
                lostEdit: latest.dirty ? latest.content : sent,
              },
        );
      }
    } catch {
      set(id, { saving: false, saveFailed: true, notice: ARTIFACT_RETRY_NOTICE });
    }

    if (get(id).dirty && !timers.has(id)) {
      schedule(id, get(id).saveFailed ? ARTIFACT_RETRY_MS : ARTIFACT_AUTOSAVE_MS);
    }
  };

  const schedule = (id: string, delay = ARTIFACT_AUTOSAVE_MS) => {
    clearTimeout(timers.get(id));

    timers.set(
      id,
      setTimeout(() => void save(id), delay),
    );
  };

  const refresh = (key: string) => {
    const { record } = get(key);

    set(key, { streaming: false, dirty: false, ...(record ? { content: record.content } : {}) });
    load(key, { force: true });
  };

  return {
    subscribe(listener: Listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    get,
    load,
    edit(key: string, content: unknown) {
      const id = resolve(key);

      if (get(id).streaming) return;

      edits.set(id, (edits.get(id) ?? 0) + 1);
      set(id, { content, dirty: true });
      schedule(id);
    },
    stream(
      key: string,
      { content, kind, title }: { content: unknown; kind?: string; title?: string },
    ) {
      const id = resolve(key);
      const state = get(id);

      if (!state.streaming && timers.has(id)) void save(id);

      const placeholderKind = state.record?.revision === 0 ? state.record.kind : kind;
      const record =
        state.record && state.record.revision > 0
          ? state.record
          : placeholderKind
            ? placeholder({ id, kind: placeholderKind, title: title ?? state.record?.title })
            : undefined;

      set(id, {
        content,
        streaming: true,
        stopped: false,
        dirty: false,
        ...(record ? { record } : {}),
      });

      if (!state.record) load(id);
    },
    settle(key: string, write: ArtifactWrite, content: unknown) {
      const id = String(write.id);

      if (key !== id) {
        states.set(id, { ...get(key), ...states.get(id) });
        aliases.set(key, id);
      }

      const state = get(id);
      const record = {
        ...placeholder(write),
        ...state.record,
        ...write,
        updatedBy: 'agent' as const,
        content,
      };

      set(id, {
        record,
        content,
        streaming: false,
        stopped: false,
        dirty: false,
        notice: undefined,
      });
    },
    refresh,
    endStreams() {
      for (const [id, state] of states) {
        if (!state.streaming) continue;

        refresh(id);
        set(id, { stopped: true });
      }
    },
    setContext(key: string, context: ArtifactPanelContext | undefined) {
      const current = get(key).context;

      if (JSON.stringify(current) === JSON.stringify(context)) return;

      set(key, { context });
    },
    dismissNotice(key: string) {
      set(key, { notice: undefined, lostEdit: undefined });
    },
    flush(key: string) {
      if (timers.has(resolve(key))) void save(key);
    },
    async flushAll() {
      await Promise.all([...timers.keys(), ...saving.keys()].map((id) => save(id)));
    },
  };
}

export type ArtifactStore = ReturnType<typeof createArtifactStore>;

function newer(next: StoredArtifact, current: StoredArtifact | undefined): StoredArtifact {
  return current && current.revision > next.revision ? current : next;
}

function placeholder({
  id,
  kind,
  title,
}: {
  id: StoredArtifact['id'];
  kind: string;
  title?: string | null;
}): StoredArtifact {
  return { id, kind, title: title ?? null, content: undefined, revision: 0, updatedBy: 'agent' };
}
