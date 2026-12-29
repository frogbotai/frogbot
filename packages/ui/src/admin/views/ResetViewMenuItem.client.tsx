'use client';

import {
  Button,
  PopupList,
  useConfig,
  useListQuery,
  usePreferences,
  useRouter,
} from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';

import {
  emitPreferencesReset,
  getGroupsPreferenceKey,
  getViewPreferenceKey,
} from './preferences.js';
import { usePageRefresh } from './records/useLiveRefresh.js';

export type ResetViewProps = {
  collectionSlug: string;
  /** The list also drops Payload's own `collection-<slug>` preference. */
  resetListPreference: boolean;
  viewSlug: string;
};

/**
 * Deletes the user's saved setup and collapsed groups for a view and reloads it with the view's
 * config defaults. It clears the query through the list, because the list keeps its own copy and
 * writes it back to the URL whenever the page renders again. A search stays, as it is typed text
 * and no part of the setup.
 */
export function useResetView({ collectionSlug, resetListPreference, viewSlug }: ResetViewProps) {
  const { config } = useConfig();
  const { syncPreference } = usePreferences();
  const { query, refineListData } = useListQuery();
  const router = useRouter();
  const refreshPage = usePageRefresh();

  const reset = async () => {
    const keys = [
      getViewPreferenceKey(collectionSlug, viewSlug),
      getGroupsPreferenceKey(collectionSlug, viewSlug),
      ...(resetListPreference ? [`collection-${collectionSlug}`] : []),
    ];

    await Promise.all(
      keys.map((key) =>
        fetch(
          formatAdminURL({ apiRoute: config.routes.api, path: `/payload-preferences/${key}` }),
          {
            credentials: 'include',
            method: 'DELETE',
          },
        ),
      ),
    );

    for (const key of keys) syncPreference(key, undefined);

    emitPreferencesReset(keys);

    await refreshPage(() => {
      const params = new URLSearchParams(window.location.search).keys();
      const names = [...params].map((param) => param.split('[', 1)[0]);
      const setup = [...names, ...Object.keys(query ?? {})].filter((name) => name !== 'search');

      void refineListData(Object.fromEntries(setup.map((name) => [name, undefined])), false);

      router.refresh();
    });
  };

  return reset;
}

/** The view menu's "Reset to default". */
export function ResetViewMenuItem(props: ResetViewProps) {
  const reset = useResetView(props);

  return (
    <PopupList.Button id="reset-view" onClick={() => void reset()}>
      Reset to default
    </PopupList.Button>
  );
}

/**
 * The toolbar's quiet "Reset view", shown while the person's stored setup differs from the view's
 * config. It does what the menu's "Reset to default" does.
 */
export function ResetViewButton(props: ResetViewProps) {
  const reset = useResetView(props);

  return (
    <Button
      buttonStyle="ghost"
      className="fb-reset-view fb-slide-up-1"
      id="reset-view-button"
      onClick={() => void reset()}
      size="medium"
    >
      Reset view
    </Button>
  );
}
