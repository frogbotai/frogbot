import type { ChatPlatformAdapter } from '../adapter.js';
import type { ArtifactPanelContext, StoredArtifact } from './types.js';

/** A person's edit saves after this long without another edit. */
export const ARTIFACT_AUTOSAVE_MS = 1000;

export const ARTIFACT_CONFLICT_NOTICE =
  "The agent saved a newer version, so your last edit wasn't saved.";

/** One artifact in the panel: the server's copy, the content shown, and whether it is saving or streaming. */
export type ArtifactState = {
  record?: StoredArtifact;
  content?: unknown;
  /** The agent is writing it now; the content is partial and read-only. */
  streaming: boolean;
  /** The person changed it since the last save. */
  dirty: boolean;
  failed: boolean;
  notice?: string;
  context?: ArtifactPanelContext;
};

/** What a finished agent write saved, from its tool result. */
export type ArtifactWrite = Pick<StoredArtifact, 'id' | 'kind' | 'title' | 'revision'>;

type Listener = () => void;

const EMPTY: ArtifactState = { streaming: false, dirty: false, failed: false };

/**
 * Holds the chat's artifacts by id, outside React, so a keystroke re-renders only what shows that
 * artifact. A streaming create is held under `call:<toolCallId>` until its result names the id.
 */
export function createArtifactStore(adapter: ChatPlatformAdapter) {
  const states = new Map<string, ArtifactState>();
  const listeners = new Set<Listener>();
  const loading = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const saving = new Set<string>();
  const aliases = new Map<string, string>();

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
          record,
          failed: false,
          ...(current.dirty || (current.streaming && current.content !== undefined)
            ? {}
            : { content: record.content }),
        });
      })
      .catch(() => set(id, { failed: true }))
      .finally(() => loading.delete(id));
  };

  const save = async (key: string) => {
    const id = resolve(key);
    const state = get(id);

    timers.delete(id);

    if (
      !adapter.saveArtifact ||
      !state.record ||
      !state.dirty ||
      state.streaming ||
      saving.has(id)
    ) {
      return;
    }

    saving.add(id);

    const sent = state.content;

    try {
      const result = await adapter.saveArtifact(state.record.id, {
        content: sent,
        revision: state.record.revision,
      });

      if ('saved' in result) {
        const latest = get(id);

        set(id, {
          record: result.saved,
          dirty: !latest.streaming && latest.content !== sent,
          notice: undefined,
        });
      } else {
        const { currentRevision, latestContent, updatedBy } = result.conflict;
        const record = {
          ...state.record,
          revision: currentRevision,
          updatedBy,
          content: latestContent,
        };

        set(id, { record, content: latestContent, dirty: false, notice: ARTIFACT_CONFLICT_NOTICE });
      }
    } catch {
      set(id, { notice: "Your edit couldn't be saved. It will retry on your next change." });
    } finally {
      saving.delete(id);
    }

    if (get(id).dirty && !timers.has(id)) schedule(id);
  };

  const schedule = (id: string) => {
    clearTimeout(timers.get(id));

    timers.set(
      id,
      setTimeout(() => void save(id), ARTIFACT_AUTOSAVE_MS),
    );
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

      const record = state.record ?? (kind ? placeholder({ id, kind, title }) : undefined);

      set(id, { content, streaming: true, dirty: false, ...(record ? { record } : {}) });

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

      set(id, { record, content, streaming: false, dirty: false, notice: undefined });
    },
    refresh(key: string) {
      set(key, { streaming: false });
      load(key, { force: true });
    },
    setContext(key: string, context: ArtifactPanelContext | undefined) {
      const current = get(key).context;

      if (JSON.stringify(current) === JSON.stringify(context)) return;

      set(key, { context });
    },
    dismissNotice(key: string) {
      set(key, { notice: undefined });
    },
    flush(key: string) {
      if (timers.has(resolve(key))) void save(key);
    },
  };
}

export type ArtifactStore = ReturnType<typeof createArtifactStore>;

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
