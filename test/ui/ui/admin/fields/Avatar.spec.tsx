import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { UploadFieldClientProps } from 'payload';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FormState = {
  avatar: unknown;
  disabled: boolean;
  fields: Record<string, { initialValue?: unknown; value?: unknown }>;
};

const { form, setValue, toast } = vi.hoisted(() => {
  const state: FormState = { avatar: undefined, disabled: false, fields: {} };

  return { form: state, setValue: vi.fn(), toast: { error: vi.fn() } };
});

vi.mock('@payloadcms/ui', () => ({
  FieldDescription: () => null,
  FieldError: () => null,
  FieldLabel: ({ label }: { label?: string }) => <span>{label}</span>,
  RenderCustomComponent: ({
    CustomComponent,
    Fallback,
  }: {
    CustomComponent?: ReactNode;
    Fallback: ReactNode;
  }) => CustomComponent ?? Fallback,
  toast,
  useConfig: () => ({
    config: { admin: { avatar: 'default' }, routes: { api: '/api' } },
    getEntityConfig: () => ({ admin: { useAsTitle: 'name' } }),
  }),
  useDocumentInfo: () => ({ collectionSlug: 'users', id: 7 }),
  useField: ({ potentiallyStalePath }: { potentiallyStalePath: string }) => ({
    customComponents: {},
    disabled: form.disabled,
    path: potentiallyStalePath,
    setValue,
    showError: false,
    value: form.avatar,
  }),
  useFormFields: (selector: (state: [typeof form.fields]) => unknown) => selector([form.fields]),
  withCondition: <T,>(Component: T) => Component,
}));

const { AvatarField } =
  await import('../../../../../packages/ui/src/admin/fields/Avatar/index.client.js');

const props: UploadFieldClientProps = {
  field: { name: 'avatar', type: 'upload', label: 'Avatar', relationTo: 'files' },
  path: 'avatar',
};

const fetchMock = vi.fn();

function setForm(avatar: unknown, avatarURL?: string) {
  form.avatar = avatar;

  form.fields = {
    avatar: { initialValue: avatar, value: avatar },
    avatarURL: { initialValue: avatarURL, value: avatarURL },
    email: { value: 'ana@example.com' },
    name: { value: 'Ana Ruiz' },
  };
}

describe('AvatarField', () => {
  beforeEach(() => {
    form.disabled = false;
    setForm(null);
    setValue.mockClear();
    toast.error.mockClear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('shows initials and Upload without a photo', () => {
    render(<AvatarField {...props} />);

    expect(screen.getByText('AR')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('shows the saved photo with Change and Remove, without fetching it', () => {
    setForm(12, '/api/files/file/ana-400x400.jpg');
    render(<AvatarField {...props} />);

    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads the picked image to the files collection and sets the field', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ doc: { id: 31, thumbnailURL: '/t/ana.jpg', url: '/ana.jpg' } }),
      ),
    );

    render(<AvatarField {...props} />);

    const file = new File(['x'], 'ana.png', { type: 'image/png' });

    fireEvent.change(screen.getByLabelText('Upload photo'), { target: { files: [file] } });
    await waitFor(() => expect(setValue).toHaveBeenCalledWith(31));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/api/files');
    expect(init.method).toBe('POST');
    expect((init.body as FormData).get('file')).toBe(file);
  });

  it('says why an upload failed and leaves the field alone', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ errors: [{ message: 'Too large' }] }), { status: 413 }),
    );

    render(<AvatarField {...props} />);

    fireEvent.change(screen.getByLabelText('Upload photo'), {
      target: { files: [new File(['x'], 'big.png', { type: 'image/png' })] },
    });

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Too large'));
    await act(() => Promise.resolve());

    expect(setValue).not.toHaveBeenCalled();
  });

  it('refuses a file that is not an image without uploading it', async () => {
    render(<AvatarField {...props} />);

    fireEvent.change(screen.getByLabelText('Upload photo'), {
      target: { files: [new File(['plain text'], 'notes.txt', { type: 'text/plain' })] },
    });

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Pick an image file.'));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(setValue).not.toHaveBeenCalled();
  });

  it('Remove clears the field', () => {
    setForm(12, '/api/files/file/ana.jpg');
    render(<AvatarField {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(setValue).toHaveBeenCalledWith(null);
  });

  it('loads the address of a photo the form changed to', async () => {
    setForm(12, '/api/files/file/ana.jpg');
    form.avatar = 40;
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 40, url: '/new.jpg' })));

    render(<AvatarField {...props} />);

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/files/40?depth=0', expect.anything()),
    );
  });

  it('shows no buttons when read-only', () => {
    form.disabled = true;
    render(<AvatarField {...props} />);

    expect(screen.queryByRole('button')).toBeNull();
  });
});
