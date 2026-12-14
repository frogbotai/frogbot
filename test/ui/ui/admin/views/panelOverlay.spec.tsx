import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FieldState = { initialValue?: unknown; value?: unknown };

const mocks = vi.hoisted(() => ({
  docId: '5' as string | undefined,
  form: {} as Record<string, FieldState>,
}));

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({
    getEntityConfig: () => ({
      fields: [
        { name: 'title', type: 'text' },
        { name: 'stage', type: 'select' },
        { name: 'due', type: 'date' },
        { name: 'owner', relationTo: 'users', type: 'relationship' },
      ],
      slug: 'tasks',
    }),
  }),
  useDocumentInfo: () => ({ collectionSlug: 'tasks', id: mocks.docId }),
  useFormFields: (select: (context: [Record<string, FieldState>]) => unknown) =>
    select([mocks.form]),
}));

const { keepSource, PanelFieldsBridge, PanelOverlayProvider, useOverlaidRows } =
  await import('../../../../../packages/ui/src/admin/views/panel/panelOverlay.client.js');

type Row = {
  color?: string;
  due?: string;
  id: number;
  owner?: unknown;
  stage?: string;
  title: string;
  when?: string;
};

const fetchMock = vi.fn();

type Normalize = (doc: Record<string, unknown>) => Row;

function Card({ normalize, rows }: { normalize?: Normalize; rows: Row[] }) {
  const shown = useOverlaidRows('tasks', rows, normalize);

  return (
    <ul>
      {shown.map((row) => (
        <li data-testid={`card-${row.id}`} key={row.id}>
          {row.title}|{row.stage}|{JSON.stringify(row.owner)}|{row.when ?? ''}
          {row.color ? `|${row.color}` : ''}
        </li>
      ))}
    </ul>
  );
}

const rows: Row[] = [
  { id: 5, owner: { id: 1, name: 'Sam' }, stage: 'todo', title: 'Old title' },
  { id: 6, stage: 'todo', title: 'Other' },
];

const OPEN = { collection: 'tasks', id: '5', mode: 'edit' as const };

function Tree({
  form = true,
  list = rows,
  normalize,
  state = OPEN,
}: {
  form?: boolean;
  list?: Row[];
  normalize?: Normalize;
  state?: { collection: string; id: string; mode: 'edit' };
}) {
  return (
    <PanelOverlayProvider state={state}>
      {form ? <PanelFieldsBridge /> : null}
      <Card normalize={normalize} rows={list} />
    </PanelOverlayProvider>
  );
}

const frame = () =>
  act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

const card = (id: number) => screen.getByTestId(`card-${id}`).textContent;

beforeEach(() => {
  mocks.docId = '5';

  mocks.form = {
    owner: { initialValue: 1, value: 1 },
    stage: { initialValue: 'todo', value: 'todo' },
    title: { initialValue: 'Old title', value: 'Old title' },
  };

  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('panel overlay', () => {
  it("shows what is typed in the panel on the record's card on the next frame, with no request", async () => {
    const view = render(<Tree />);

    mocks.form = { ...mocks.form, title: { initialValue: 'Old title', value: 'New title' } };
    view.rerender(<Tree />);
    await frame();

    expect(card(5)).toBe('New title|todo|{"id":1,"name":"Sam"}|');
    expect(card(6)).toBe('Other|todo||');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('moves a select live, and never draws a relationship id over the populated row', async () => {
    const view = render(<Tree />);

    mocks.form = {
      ...mocks.form,
      owner: { initialValue: 1, value: 2 },
      stage: { initialValue: 'todo', value: 'done' },
    };

    view.rerender(<Tree />);
    await frame();

    expect(card(5)).toBe('Old title|done|{"id":1,"name":"Sam"}|');
  });

  it('reverts the card when the panel leaves without saving', async () => {
    const view = render(<Tree />);

    mocks.form = { ...mocks.form, title: { initialValue: 'Old title', value: 'Unsaved' } };
    view.rerender(<Tree />);
    await frame();

    expect(card(5)).toMatch(/^Unsaved/);

    view.rerender(<Tree form={false} />);

    expect(card(5)).toMatch(/^Old title/);
  });

  it('reverts the card when the panel navigates, even before its form unmounts', async () => {
    const view = render(<Tree />);

    mocks.form = { ...mocks.form, title: { initialValue: 'Old title', value: 'Unsaved' } };
    view.rerender(<Tree />);
    await frame();

    expect(card(5)).toMatch(/^Unsaved/);

    view.rerender(<Tree state={{ collection: 'tasks', id: '6', mode: 'edit' }} />);

    expect(card(5)).toMatch(/^Old title/);
  });

  it('keeps the saved value after a save, with no blink back', async () => {
    const view = render(<Tree />);

    mocks.form = { ...mocks.form, title: { initialValue: 'Old title', value: 'Saved title' } };
    view.rerender(<Tree />);
    await frame();

    const saved = rows.map((row) => (row.id === 5 ? { ...row, title: 'Saved title' } : row));

    view.rerender(<Tree list={saved} />);

    expect(card(5)).toMatch(/^Saved title/);

    mocks.form = { ...mocks.form, title: { initialValue: 'Saved title', value: 'Saved title' } };
    view.rerender(<Tree list={saved} />);
    await frame();

    expect(card(5)).toMatch(/^Saved title/);
  });

  it('keeps typing that came after an autosave on top of the autosaved row', async () => {
    const view = render(<Tree />);

    mocks.form = { ...mocks.form, title: { initialValue: 'Old title', value: 'Draft 1 and more' } };
    view.rerender(<Tree />);
    await frame();

    const autosaved = rows.map((row) => (row.id === 5 ? { ...row, title: 'Draft 1' } : row));

    view.rerender(<Tree list={autosaved} />);
    await frame();

    expect(card(5)).toMatch(/^Draft 1 and more/);
  });

  it("derives the view's row again from the overlaid record", async () => {
    const normalize = keepSource((doc) => ({ ...(doc as Row), when: String(doc.due) }));
    const view = render(<Tree normalize={normalize} />);

    mocks.form = { ...mocks.form, due: { initialValue: '2026-12-01', value: '2026-12-20' } };
    view.rerender(<Tree normalize={normalize} />);
    await frame();

    expect(card(5)).toMatch(/\|2026-12-20$/);
  });

  it('shows nothing for a create form, which has no card yet', async () => {
    mocks.docId = undefined;
    const view = render(<Tree />);

    mocks.form = { ...mocks.form, title: { initialValue: '', value: 'New' } };
    view.rerender(<Tree />);
    await frame();

    expect(card(5)).toMatch(/^Old title/);
  });

  it('derives the row from the record, not from the row it derived before', async () => {
    const normalize = keepSource((doc) => ({
      ...(doc as Row),
      color: doc.color === 'high' ? 'red' : undefined,
    }));

    const list = [normalize({ color: 'high', id: 5, stage: 'todo', title: 'Old title' })];
    const view = render(<Tree list={list} normalize={normalize} />);

    expect(card(5)).toMatch(/\|red$/);

    mocks.form = { ...mocks.form, title: { initialValue: 'Old title', value: 'Typed' } };
    view.rerender(<Tree list={list} normalize={normalize} />);
    await frame();

    expect(card(5)).toMatch(/^Typed.*\|red$/);
  });

  it("ignores the old form's late writes after the panel moved to another record", async () => {
    const view = render(<Tree />);
    const next = { collection: 'tasks', id: '6', mode: 'edit' as const };

    mocks.form = { ...mocks.form, title: { initialValue: 'Old title', value: 'Unsaved' } };
    view.rerender(<Tree />);
    await frame();
    view.rerender(<Tree state={next} />);

    mocks.form = { ...mocks.form, title: { initialValue: 'Old title', value: 'Unsaved again' } };
    view.rerender(<Tree state={next} />);
    await frame();

    expect(card(5)).toMatch(/^Old title/);
  });
});
