import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  docInfo: {} as Record<string, unknown>,
  done: false,
  embedded: false,
  form: {} as Record<string, { value: unknown }>,
  formDisabled: false,
  livePreview: { enabled: false, on: false, set: vi.fn(), url: '' },
  modified: false,
  open: vi.fn(),
  permissions: {} as Record<string, unknown>,
  submit: vi.fn(() => Promise.resolve()),
  useAsDone: undefined as string | undefined,
  versions: undefined as unknown,
}));

vi.mock('@payloadcms/ui', () => ({
  Button: ({
    'aria-label': label,
    'aria-pressed': pressed,
    children,
    disabled,
    onClick,
  }: {
    'aria-label'?: string;
    'aria-pressed'?: boolean;
    children: unknown;
    disabled?: boolean;
    onClick?: () => void;
  }) => (
    <button
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {children as never}
    </button>
  ),
  ConfirmationModal: () => null,
  toast: Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn(), success: vi.fn() }),
  useAuth: () => ({ permissions: mocks.permissions }),
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { useAsDone: mocks.useAsDone } }, useAsTitle: 'title' },
      fields: [
        { name: 'title', type: 'text' },
        { name: 'subtasks', type: 'join', collection: 'tasks', on: 'parent' },
        { name: 'parent', type: 'relationship', relationTo: 'tasks' },
      ],
      labels: { plural: 'Tasks', singular: 'Task' },
      slug: 'tasks',
      versions: mocks.versions,
    }),
  }),
  useDocumentInfo: () => mocks.docInfo,
  useDocumentTitle: () => ({ title: 'Budget feature' }),
  useEditDepth: () => 1,
  useField: () => ({
    setValue: (value: boolean) => {
      mocks.done = value;
      mocks.modified = true;
    },
    value: mocks.done,
  }),
  useForm: () => ({ disabled: mocks.formDisabled, submit: mocks.submit }),
  useFormFields: (selector: (state: [Record<string, { value: unknown }>]) => unknown) =>
    selector([mocks.form]),
  useFormBackgroundProcessing: () => false,
  useFormModified: () => mocks.modified,
  useFormProcessing: () => false,
  useHotkey: vi.fn(),
  useLivePreviewContext: () => ({
    isLivePreviewEnabled: mocks.livePreview.enabled,
    isLivePreviewing: mocks.livePreview.on,
    setIsLivePreviewing: mocks.livePreview.set,
    url: mocks.livePreview.url,
  }),
  useLocale: () => undefined,
  useModal: () => ({ closeModal: vi.fn(), openModal: vi.fn() }),
  useTranslation: () => ({
    i18n: { language: 'en', t: (key: string) => key },
    t: (key: string) => key,
  }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  usePanelLayout: () => ({ titlePath: 'title' }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  useRecordPanel: () => ({
    back: vi.fn(),
    close: vi.fn(),
    collectionSlug: 'tasks',
    create: vi.fn(),
    embedded: mocks.embedded,
    expand: vi.fn(),
    guard: vi.fn(),
    notify: vi.fn(),
    open: mocks.open,
    reset: vi.fn(),
    switchTo: vi.fn(),
  }),
}));

const { RecordPanelHeader } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelHeader.client.js');

const { SidePanelMenuItem, SidePanelProvider, useSidePanel } =
  await import('../../../../../packages/ui/src/index');

function OnlyWhenSaved() {
  return null;
}

beforeEach(() => {
  mocks.permissions = { collections: { tasks: { create: false } } };
  mocks.docInfo = { collectionSlug: 'tasks', hasSavePermission: true };
  mocks.done = false;
  mocks.submit.mockReset();

  mocks.submit.mockImplementation(() => {
    mocks.modified = false;

    return Promise.resolve();
  });

  mocks.modified = false;
  mocks.useAsDone = undefined;
  mocks.versions = undefined;

  mocks.form = {};
  mocks.formDisabled = false;
  mocks.livePreview = { enabled: false, on: false, set: vi.fn(), url: '' };
  mocks.embedded = false;
  mocks.open.mockReset();
});

describe('record panel header', () => {
  it('keeps the chat panel’s back link and opened items when embedded in it', async () => {
    const user = userEvent.setup();
    let panel: ReturnType<typeof useSidePanel>;

    function Capture() {
      panel = useSidePanel();

      return null;
    }

    window.history.replaceState(null, '', '/admin/chats/1');
    mocks.embedded = true;
    mocks.docInfo = { ...mocks.docInfo, id: 9 };

    render(
      <SidePanelProvider>
        <Capture />
        <RecordPanelHeader />
      </SidePanelProvider>,
    );

    act(() => void panel?.open({ id: 'notes', kind: 'asset', label: 'notes.md' }));

    act(
      () => void panel?.open({ id: 'tasks/9', kind: 'record', label: 'Plan' }, { from: 'panel' }),
    );

    expect(screen.getByRole('button', { name: 'Back to notes.md' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'general:moreOptions' }));

    expect(await screen.findByRole('menuitem', { name: 'notes.md' })).toBeTruthy();
  });

  it('links a subtask opened from a view back to its parent task', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn((_url: string) =>
      Promise.resolve({
        json: () => Promise.resolve({ id: 4, title: 'Design the pricing page' }),
        ok: true,
      }),
    );

    vi.stubGlobal('fetch', fetchMock);
    mocks.docInfo = { ...mocks.docInfo, id: 9 };
    mocks.form = { parent: { value: 4 } };

    render(<RecordPanelHeader />);

    await user.click(
      await screen.findByRole('button', { name: 'Back to Design the pricing page' }),
    );

    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/tasks/4?depth=0');
    expect(mocks.open).toHaveBeenCalledWith('4');

    vi.unstubAllGlobals();
  });

  describe('live preview', () => {
    beforeEach(() => {
      mocks.livePreview = {
        enabled: true,
        on: false,
        set: vi.fn(),
        url: 'http://localhost/pages/home',
      };
    });

    it('shows the button beside the save state for a saved record, and toggles Payload’s preview', async () => {
      const user = userEvent.setup();

      mocks.docInfo = { ...mocks.docInfo, id: 9 };

      const { container } = render(<RecordPanelHeader />);
      const button = screen.getByRole('button', { name: 'general:livePreview' });

      expect(button.getAttribute('aria-pressed')).toBe('false');
      expect(button.closest('.fb-side-panel-bar__status')).toBe(
        container.querySelector('.fb-side-panel-bar__status'),
      );

      await user.click(button);

      expect(mocks.livePreview.set).toHaveBeenCalledWith(true);
    });

    it('shows the button pressed and the title in the bar while the preview is on', () => {
      mocks.docInfo = { ...mocks.docInfo, id: 9 };
      mocks.livePreview.on = true;

      const { container } = render(<RecordPanelHeader />);

      expect(
        screen.getByRole('button', { name: 'general:livePreview' }).getAttribute('aria-pressed'),
      ).toBe('true');
      expect(container.querySelector('.fb-side-panel-bar__title')?.textContent).toBe(
        'Budget feature',
      );
    });

    it('leaves the button out of a new record', () => {
      render(<RecordPanelHeader />);

      expect(screen.queryByRole('button', { name: 'general:livePreview' })).toBeNull();
    });

    it('leaves the button out when the collection has no live preview URL', () => {
      mocks.docInfo = { ...mocks.docInfo, id: 9 };
      mocks.livePreview.url = '';

      render(<RecordPanelHeader />);

      expect(screen.queryByRole('button', { name: 'general:livePreview' })).toBeNull();
    });

    it('leaves the button out when the collection has no live preview', () => {
      mocks.docInfo = { ...mocks.docInfo, id: 9 };
      mocks.livePreview.enabled = false;

      render(<RecordPanelHeader />);

      expect(screen.queryByRole('button', { name: 'general:livePreview' })).toBeNull();
    });
  });

  it('hides the ••• button on a new record when no item applies and the action renders nothing', () => {
    render(<RecordPanelHeader actions={[<OnlyWhenSaved key="a" />]} />);

    expect(screen.queryByRole('button', { name: 'general:moreOptions' })).toBeNull();
  });

  it('shows the ••• button on a new record when an action renders an item', async () => {
    const user = userEvent.setup();

    render(
      <RecordPanelHeader actions={[<SidePanelMenuItem key="a">Track time</SidePanelMenuItem>]} />,
    );

    await user.click(screen.getByRole('button', { name: 'general:moreOptions' }));

    expect(await screen.findByRole('menuitem', { name: 'Track time' })).toBeTruthy();
  });

  it('adds no separator before actions that render nothing', async () => {
    const user = userEvent.setup();
    mocks.docInfo = { collectionSlug: 'tasks', hasSavePermission: true, id: '1' };
    render(<RecordPanelHeader actions={[<OnlyWhenSaved key="a" />]} />);

    await user.click(screen.getByRole('button', { name: 'general:moreOptions' }));
    const menu = await screen.findByRole('menu');

    expect(menu.querySelector('[role="separator"]')).toBeNull();
  });

  it('leads a saved useAsDone record with Mark complete, which saves without a toast', async () => {
    const user = userEvent.setup();
    mocks.useAsDone = 'completed';
    mocks.docInfo = { collectionSlug: 'tasks', hasSavePermission: true, id: '1' };
    const { container } = render(<RecordPanelHeader />);

    const lead = container.querySelector('.fb-side-panel-bar__lead')!;

    await user.click(within(lead as HTMLElement).getByRole('button', { name: 'Mark complete' }));

    expect(mocks.submit).toHaveBeenCalledWith({ disableSuccessStatus: true });
    expect(container.querySelector('.fb-side-panel-bar__status')?.textContent ?? '').toBe('');
  });

  it('leaves Mark complete out of a new record', () => {
    mocks.useAsDone = 'completed';
    const { container } = render(<RecordPanelHeader />);

    expect(container.querySelector('.fb-side-panel-bar__lead')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark complete' })).toBeNull();
  });

  it('hides Mark complete while unsaved edits wait for Save, so it never saves them', () => {
    mocks.modified = true;
    mocks.useAsDone = 'completed';
    mocks.docInfo = { collectionSlug: 'tasks', hasSavePermission: true, id: '1' };
    render(<RecordPanelHeader />);

    expect(screen.queryByRole('button', { name: 'Mark complete' })).toBeNull();
    expect(screen.getByRole('button', { name: 'general:save' })).toBeTruthy();
  });

  it('never leaves a second quick click unsaved behind Unsaved/Save', async () => {
    const user = userEvent.setup();
    mocks.useAsDone = 'completed';
    mocks.docInfo = { collectionSlug: 'tasks', hasSavePermission: true, id: '1' };
    let busy = false;
    let saved = false;
    let finish = () => {};

    mocks.submit.mockImplementation(() => {
      if (busy) return Promise.resolve();
      busy = true;
      const value = mocks.done;

      return new Promise<void>((resolve) => {
        finish = () => {
          saved = value;
          mocks.modified = false;
          busy = false;
          resolve();
        };
      });
    });

    const { container, rerender } = render(<RecordPanelHeader />);
    const lead = () => container.querySelector<HTMLElement>('.fb-side-panel-bar__lead');

    await user.click(within(lead()!).getByRole('button', { name: 'Mark complete' }));
    rerender(<RecordPanelHeader />);
    await user.click(lead()!.querySelector('button')!);
    rerender(<RecordPanelHeader />);

    await act(async () => {
      finish();
      await Promise.resolve();
    });

    rerender(<RecordPanelHeader />);

    expect({ field: mocks.done, server: saved }).toEqual({ field: true, server: true });
    expect(screen.queryByRole('button', { name: 'general:save' })).toBeNull();
    expect(lead()).not.toBeNull();
  });

  describe('saves like the edit view', () => {
    const saved = { collectionSlug: 'tasks', hasSavePermission: true, id: '1' };

    it('shows Unsaved and Save without drafts', () => {
      mocks.modified = true;
      mocks.docInfo = saved;
      render(<RecordPanelHeader />);

      expect(screen.getByText('Unsaved')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'general:save' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'version:publish' })).toBeNull();
    });

    it('shows Save draft and Publish with drafts, and Publish waits for a change', () => {
      mocks.versions = { drafts: true };
      mocks.docInfo = { ...saved, hasPublishPermission: true, hasPublishedDoc: true };
      const { rerender } = render(<RecordPanelHeader />);

      const draft = screen.getByRole('button', { name: 'version:saveDraft' });
      const publish = screen.getByRole('button', { name: 'version:publish' });

      expect([draft.hasAttribute('disabled'), publish.hasAttribute('disabled')]).toEqual([
        true,
        true,
      ]);

      mocks.modified = true;
      rerender(<RecordPanelHeader />);

      expect(screen.getByText('Unsaved')).toBeTruthy();
      expect(
        screen.getByRole('button', { name: 'version:saveDraft' }).hasAttribute('disabled'),
      ).toBe(false);
      expect(screen.getByRole('button', { name: 'version:publish' }).hasAttribute('disabled')).toBe(
        false,
      );
    });

    it('clicks Payload’s own Save draft and Publish buttons', async () => {
      const user = userEvent.setup();
      mocks.versions = { drafts: true };
      mocks.modified = true;
      mocks.docInfo = { ...saved, hasPublishPermission: true };
      const clicks: string[] = [];
      const { container } = render(
        <div className="fb-record-panel">
          <RecordPanelHeader />
          <div className="fb-record-panel__body">
            <form>
              <button id="action-save-draft" onClick={() => clicks.push('draft')} type="button" />
              <button id="action-save" onClick={() => clicks.push('publish')} type="button" />
            </form>
          </div>
        </div>,
      );

      const header = container.querySelector<HTMLElement>('.fb-record-panel-header')!;

      await user.click(within(header).getByRole('button', { name: 'version:saveDraft' }));
      await user.click(within(header).getByRole('button', { name: 'version:publish' }));

      expect(clicks).toEqual(['draft', 'publish']);
    });

    it('shows Saved and Publish with autosave, and Saving… once an edit waits 300 ms', () => {
      vi.useFakeTimers();
      mocks.versions = { drafts: { autosave: true } };
      mocks.docInfo = { ...saved, hasPublishPermission: true, hasPublishedDoc: true };
      const { rerender } = render(<RecordPanelHeader />);

      expect(screen.getByText('Saved')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'version:saveDraft' })).toBeNull();
      expect(screen.getByRole('button', { name: 'version:publish' })).toBeTruthy();

      mocks.modified = true;
      rerender(<RecordPanelHeader />);

      expect(screen.getByText('Saved')).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(300);
      });

      expect(screen.getByText('Saving…')).toBeTruthy();

      vi.useRealTimers();
    });

    it('tags a draft with unpublished changes', () => {
      mocks.versions = { drafts: true };
      mocks.docInfo = { ...saved, hasPublishedDoc: true, unpublishedVersionCount: 2 };
      render(<RecordPanelHeader />);

      expect(screen.getByText('version:changed')).toBeTruthy();
    });

    describe("the collection's PublishButton", () => {
      function ReviewButton() {
        const modified = mocks.modified;

        return modified ? (
          <button onClick={() => mocks.submit()} type="button">
            Submit for review
          </button>
        ) : (
          <span>In review</span>
        );
      }

      it('takes Publish’s place and the tag’s, keeping Save draft and the marker', () => {
        mocks.versions = { drafts: true };
        mocks.modified = true;
        mocks.docInfo = { ...saved, hasPublishedDoc: true, unpublishedVersionCount: 1 };
        render(<RecordPanelHeader publish={<ReviewButton />} />);

        expect(screen.getByRole('button', { name: 'Submit for review' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'version:publish' })).toBeNull();
        expect(screen.getByRole('button', { name: 'version:saveDraft' })).toBeTruthy();
        expect(screen.getByText('Unsaved')).toBeTruthy();
      });

      it('leaves out the Changed tag the built-in Publish shows', () => {
        mocks.versions = { drafts: true };
        mocks.docInfo = { ...saved, hasPublishedDoc: true, unpublishedVersionCount: 1 };
        render(<RecordPanelHeader publish={<ReviewButton />} />);

        expect(screen.getByText('In review')).toBeTruthy();
        expect(screen.queryByText('version:changed')).toBeNull();
      });

      it('follows the form as the draft changes, without reopening', () => {
        mocks.versions = { drafts: { autosave: true } };
        mocks.docInfo = { ...saved, hasPublishedDoc: true };
        const { rerender } = render(<RecordPanelHeader publish={<ReviewButton />} />);

        expect(screen.getByText('In review')).toBeTruthy();

        mocks.modified = true;
        rerender(<RecordPanelHeader publish={<ReviewButton />} />);

        expect(screen.getByRole('button', { name: 'Submit for review' })).toBeTruthy();
        expect(screen.getByText('Saved')).toBeTruthy();
      });

      it('shows nothing on a trashed record, even to a user who can save', () => {
        mocks.versions = { drafts: true };
        mocks.docInfo = { ...saved, isTrashed: true };
        render(<RecordPanelHeader publish={<span>In review</span>} />);

        expect(screen.queryByText('In review')).toBeNull();
        expect(screen.queryByRole('button', { name: 'version:publish' })).toBeNull();
      });

      it('shows nothing while another user holds the record’s lock', () => {
        mocks.versions = { drafts: true };
        mocks.docInfo = { ...saved, currentEditor: { id: 2 }, isLocked: true };
        mocks.formDisabled = true;
        render(<RecordPanelHeader publish={<span>In review</span>} />);

        expect(screen.queryByText('In review')).toBeNull();
        expect(screen.queryByRole('button', { name: 'version:publish' })).toBeNull();
      });

      it('shows nothing to a user who can’t save', () => {
        mocks.versions = { drafts: true };
        mocks.docInfo = { ...saved, hasSavePermission: false };
        render(<RecordPanelHeader publish={<span>In review</span>} />);

        expect(screen.queryByText('In review')).toBeNull();
      });

      it('submits the record’s form from a submit button that belongs to no form', async () => {
        const user = userEvent.setup();
        mocks.versions = { drafts: true };
        mocks.docInfo = saved;

        render(
          <RecordPanelHeader
            publish={
              <>
                <button type="submit">Submit for review</button>
                <button type="button">Other</button>
                <form onSubmit={(event) => event.preventDefault()}>
                  <button type="submit">Own form</button>
                </form>
              </>
            }
          />,
        );

        await user.click(screen.getByRole('button', { name: 'Other' }));
        await user.click(screen.getByRole('button', { name: 'Own form' }));

        expect(mocks.submit).not.toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: 'Submit for review' }));

        expect(mocks.submit).toHaveBeenCalledTimes(1);
      });
    });

    it('marks complete as a draft on a drafts collection, never publishing', async () => {
      const user = userEvent.setup();
      mocks.versions = { drafts: true };
      mocks.useAsDone = 'completed';
      mocks.docInfo = { ...saved, setUnpublishedVersionCount: vi.fn() };
      mocks.submit.mockResolvedValue({ res: { ok: true } } as never);
      render(<RecordPanelHeader />);

      await user.click(screen.getByRole('button', { name: 'Mark complete' }));

      expect(mocks.submit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: '/api/tasks/1?depth=0&draft=true&fallback-locale=null',
          method: 'PATCH',
          overrides: { _status: 'draft' },
        }),
      );
    });

    it('marks complete through the autosave path on an autosave collection', async () => {
      const user = userEvent.setup();
      mocks.versions = { drafts: { autosave: true } };
      mocks.useAsDone = 'completed';
      mocks.docInfo = { ...saved, setUnpublishedVersionCount: vi.fn() };
      mocks.submit.mockResolvedValue({ res: { ok: true } } as never);
      render(<RecordPanelHeader />);

      await user.click(screen.getByRole('button', { name: 'Mark complete' }));

      expect(mocks.submit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: '/api/tasks/1?depth=0&draft=true&fallback-locale=null&autosave=true',
          overrides: { _status: 'draft' },
          submissionType: 'autosave',
        }),
      );
    });
  });
});
