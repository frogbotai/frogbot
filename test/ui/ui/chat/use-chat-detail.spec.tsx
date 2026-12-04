import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { useChatDetail } from '../../../../packages/ui/src/chat/use-chat-detail';

describe('useChatDetail', () => {
  it('keeps a newer pick when an older pick fails to save', async () => {
    const saves: { resolve: () => void; reject: () => void }[] = [];

    const adapter = {
      saveDetail: () =>
        new Promise<void>((resolve, reject) => {
          saves.push({ resolve, reject });
        }),
    } as unknown as ChatPlatformAdapter;

    const first = renderHook(() => useChatDetail({ adapter, saved: 'normal' }));

    act(() => first.result.current.pick('focus'));
    act(() => first.result.current.pick('verbose'));

    await act(async () => {
      saves[1].resolve();
      saves[0].reject();
      await Promise.resolve();
    });

    first.unmount();

    const again = renderHook(() => useChatDetail({ adapter, saved: 'normal' }));

    expect(again.result.current.level).toBe('verbose');
  });
});
