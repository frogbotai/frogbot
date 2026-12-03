'use client';

import { createContext, type ReactNode, use, useMemo, useSyncExternalStore } from 'react';

import type { ChatPlatformAdapter } from '../adapter.js';
import { type ArtifactState, type ArtifactStore, createArtifactStore } from './store.js';
import type { ArtifactKinds } from './types.js';

type ArtifactsContextValue = { store: ArtifactStore; kinds: ArtifactKinds };

const ArtifactsContext = createContext<ArtifactsContextValue | undefined>(undefined);

/** Holds the chat's artifacts and the components that show each kind. `ChatProvider` mounts it. */
export function ArtifactsProvider({
  adapter,
  children,
  kinds,
}: {
  adapter: ChatPlatformAdapter;
  children: ReactNode;
  kinds: ArtifactKinds;
}) {
  const store = useMemo(() => createArtifactStore(adapter), [adapter]);
  const value = useMemo(() => ({ store, kinds }), [kinds, store]);

  return <ArtifactsContext value={value}>{children}</ArtifactsContext>;
}

/** The chat's artifact store and kind components, inside `ChatProvider`. */
export function useArtifacts(): ArtifactsContextValue | undefined {
  return use(ArtifactsContext);
}

const NONE: ArtifactState = { streaming: false, dirty: false, failed: false };

/** One artifact's state, re-rendering only when it changes. */
export function useArtifact(key: string | undefined): ArtifactState {
  const store = use(ArtifactsContext)?.store;

  return useSyncExternalStore(
    (listener) => store?.subscribe(listener) ?? (() => undefined),
    () => (store && key !== undefined ? store.get(key) : NONE),
    () => NONE,
  );
}
