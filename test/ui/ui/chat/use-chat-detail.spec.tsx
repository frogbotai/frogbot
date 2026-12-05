import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useChatDetail } from '../../../../packages/ui/src/chat/use-chat-detail';

describe('useChatDetail', () => {
  it('shows the saved pick over every level set in code', () => {
    const { result } = renderHook(() =>
      useChatDetail({ saved: 'focus', detail: 'verbose', agentDefault: 'normal' }),
    );

    expect(result.current.level).toBe('focus');
  });

  it('follows the detail set in code when nothing is saved, with no picker of its own', () => {
    const { result, rerender } = renderHook(
      ({ detail }: { detail?: 'verbose' | 'focus' }) =>
        useChatDetail({ detail, providerDetail: 'focus', agentDefault: 'verbose' }),
      { initialProps: {} },
    );

    expect(result.current.level).toBe('focus');

    rerender({ detail: 'verbose' });

    expect(result.current.level).toBe('verbose');
    expect('pick' in result.current).toBe(false);
  });

  it('adds streamed summaries over loaded ones and ignores malformed ones', () => {
    const { result } = renderHook(() => useChatDetail({ loaded: { 'a+1': 'Read a page' } }));

    act(() => {
      result.current.receive({ type: 'data-summary', data: { key: 'a+1', text: 'Read docs' } });
      result.current.receive({ type: 'data-summary', data: { key: 'b+1' } });
      result.current.receive({ type: 'data-other', data: { key: 'c+1', text: 'x' } });
    });

    expect(result.current.summaries).toEqual({ 'a+1': 'Read docs' });
  });
});
