'use client';

import type { ChatDetail } from '@frogbotai/protocol';
import {
  FieldDescription,
  FieldLabel,
  ReactSelect,
  usePreferences,
  useTranslation,
} from '@payloadcms/ui';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const CHAT_DETAIL_PREFERENCE = 'chat-detail';

const levels = ['verbose', 'normal', 'focus'] as const satisfies readonly ChatDetail[];

type ChatDetailPick = ChatDetail | 'default';

function isChatDetail(value: unknown): value is ChatDetail {
  return (levels as readonly unknown[]).includes(value);
}

function useSettingsSlot(pathname: string) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const anchor =
      document.querySelector('.payload-settings__theme') ??
      document.querySelector('.payload-settings__language');

    if (!anchor) {
      setSlot(null);

      return;
    }

    const element = document.createElement('div');

    element.className = 'payload-settings__chat-detail';
    anchor.after(element);
    setSlot(element);

    return () => element.remove();
  }, [pathname]);

  return slot;
}

function ChatDetailSelect() {
  const { getPreference, setPreference } = usePreferences();
  const { i18n } = useTranslation();
  const t = (key: string) => i18n.t(key as Parameters<typeof i18n.t>[0]);
  const [value, setValue] = useState<ChatDetailPick>();

  useEffect(() => {
    let current = true;

    void getPreference<unknown>(CHAT_DETAIL_PREFERENCE).then((saved) => {
      if (current) setValue(isChatDetail(saved) ? saved : 'default');
    });

    return () => {
      current = false;
    };
  }, [getPreference]);

  const options: { label: string; value: ChatDetailPick }[] = [
    { label: t('frogbot:chatDetail_default'), value: 'default' },
    ...levels.map((level) => ({ label: t(`frogbot:chatDetail_${level}`), value: level })),
  ];

  return (
    <>
      <FieldLabel htmlFor="chat-detail-select" label={t('frogbot:chatDetail')} />
      <ReactSelect
        inputId="chat-detail-select"
        isClearable={false}
        onChange={(option) => {
          const next = Array.isArray(option) ? option[0] : option;

          const picked = options.find((option) => option.value === next?.value)?.value;

          if (!picked) return;

          setValue(picked);
          void setPreference(CHAT_DETAIL_PREFERENCE, picked);
        }}
        options={options}
        value={options.find((option) => option.value === value)}
      />
      <FieldDescription description={t('frogbot:chatDetailDescription')} path="chat-detail" />
    </>
  );
}

/**
 * Adds the chat detail level to the FrogBot Settings on the account page, after Theme, saved to
 * the person's preferences so every chat they open shows that much of a turn's work.
 */
export function ChatDetailSetting({ pathname }: { pathname: string }) {
  const slot = useSettingsSlot(pathname);

  if (!slot?.isConnected) return null;

  return createPortal(<ChatDetailSelect />, slot);
}
