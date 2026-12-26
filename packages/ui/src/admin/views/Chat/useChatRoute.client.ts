'use client';

import { usePathname, useRouter, useRouteTransition } from '@payloadcms/ui';
import { useEffect, useRef, useState } from 'react';

import { shallowRouteState } from '../../utilities/shallowRoute.js';

type UseChatRouteArgs = {
  chatId?: number | string;
  documentPath: string;
  newChatPath: string;
};

type ChatRoute = {
  onChatIdChange: (chatId: number | string | undefined) => void;
  openChat: (chatId: number | string) => void;
  openNewChat: () => void;
  session: number;
  titleChatId: number | string | undefined;
};

/**
 * Keeps an open chat and the page's address in step: a new chat gets its own address without a
 * reload, and leaving it starts the page over.
 */
export function useChatRoute({ chatId, documentPath, newChatPath }: UseChatRouteArgs): ChatRoute {
  const pathname = usePathname();
  const router = useRouter();
  const { startRouteTransition } = useRouteTransition();
  const [titleChatId, setTitleChatId] = useState(chatId);
  const [routeChatId, setRouteChatId] = useState(chatId);
  const [threadPath, setThreadPath] = useState<string>();
  const [viewedPathname, setViewedPathname] = useState(pathname);
  const [session, setSession] = useState(0);
  const createdPath = useRef<string | undefined>(undefined);

  if (routeChatId !== chatId) {
    setRouteChatId(chatId);
    setTitleChatId(chatId);
  }

  if (viewedPathname !== pathname) {
    setViewedPathname(pathname);

    if (viewedPathname === threadPath) {
      setThreadPath(undefined);
      setTitleChatId(undefined);
      setSession(session + 1);
    }
  }

  const chatPath = (id: string | number) => `${documentPath}/${encodeURIComponent(String(id))}`;
  const routedPath = chatId === undefined ? threadPath : chatPath(chatId);

  const staleThread =
    chatId === undefined &&
    pathname !== threadPath &&
    pathname !== newChatPath &&
    pathname.startsWith(`${documentPath}/`);

  useEffect(() => {
    if (threadPath !== undefined) createdPath.current = undefined;
  }, [threadPath]);

  useEffect(() => {
    if (staleThread && pathname !== createdPath.current) {
      void startRouteTransition(() => router.refresh());
    }
  }, [pathname, router, staleThread, startRouteTransition]);

  const onChatIdChange = (nextChatId: string | number | undefined) => {
    setTitleChatId(nextChatId);

    if (nextChatId === undefined) return;

    const path = chatPath(nextChatId);

    if (path === routedPath) return;

    if (routedPath === undefined) {
      createdPath.current = path;
      setThreadPath(path);

      window.history.replaceState(
        { [shallowRouteState]: true },
        '',
        `${path}${window.location.search}`,
      );

      return;
    }

    void startRouteTransition(() => router.push(path));
  };

  const openChat = (id: number | string) => {
    void startRouteTransition(() => router.push(chatPath(id)));
  };

  const openNewChat = () => {
    void startRouteTransition(() => router.push(newChatPath));
  };

  return { onChatIdChange, openChat, openNewChat, session, titleChatId };
}
