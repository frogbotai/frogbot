import { act, render } from '@testing-library/react';
import type { ClientField, DefaultCellComponentProps } from 'payload';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FieldCell } from '../../../../../packages/ui/src/admin/fields/FieldCell/index.client';
import { RelationshipCell } from '../../../../../packages/ui/src/admin/fields/RelationshipCell/index.client';

type Documents = Record<string, Record<string, false | null | Record<string, unknown>>>;

const mocks = vi.hoisted(() => ({
  documents: {} as Documents,
  requests: [] as { relationTo: string; value: number | string }[][],
  setDocuments: undefined as unknown as (documents: Documents) => void,
  visible: true,
}));

vi.mock('@payloadcms/ui', async (importOriginal) => {
  const { createElement, useEffect, useState } = await import('react');

  return {
    ...(await importOriginal<object>()),
    DefaultCell: () => createElement('span', null, 'payload-default-cell'),
    Link: ({ children, href }: { children: ReactNode; href: string }) =>
      createElement('a', { href }, children),
    Thumbnail: ({ doc, fileSrc }: { doc: { filename?: string }; fileSrc?: string }) =>
      createElement('img', { alt: doc.filename, src: fileSrc }),
    useConfig: () => ({
      config: {
        admin: { dateFormat: 'MMMM do yyyy' },
        routes: { admin: '/admin' },
      },
      getEntityConfig: ({ collectionSlug }: { collectionSlug: string }) => ({
        admin: { useAsTitle: 'name' },
        slug: collectionSlug,
        ...(collectionSlug === 'folders' ? { hierarchy: {} } : {}),
      }),
    }),
    useIntersect: () => [
      () => undefined,
      mocks.visible ? { boundingClientRect: { top: 0 } } : undefined,
    ],
    useListRelationships: () => {
      const [documents, setDocuments] = useState(mocks.documents);

      useEffect(() => {
        mocks.setDocuments = setDocuments;
      }, []);

      return {
        documents,
        getRelationships: (docs: { relationTo: string; value: number | string }[]) => {
          mocks.requests.push(docs);
        },
      };
    },
    useTranslation: () => ({
      i18n: { language: 'en' },
      t: (key: string, options?: { count?: number }) =>
        key === 'fields:itemsAndMore' ? `and ${options?.count} more` : key,
    }),
  };
});

vi.mock('@payloadcms/ui/shared', () => ({
  formatDocTitle: ({ data }: { data: { name?: string } }) => data.name ?? '',
}));

const board = {
  name: 'board',
  type: 'relationship',
  label: 'Board',
  relationTo: 'boards',
} as unknown as ClientField;

function cell(props: Partial<DefaultCellComponentProps> & { empty?: 'blank' | 'dash' } = {}) {
  return render(
    <RelationshipCell
      cellData={7}
      collectionSlug="pins"
      field={board}
      link={false}
      rowData={{ id: 1 }}
      {...props}
    />,
  );
}

beforeEach(() => {
  mocks.documents = {};
  mocks.requests = [];
  mocks.visible = true;
});

describe('RelationshipCell', () => {
  it('shows a shimmer, not "<No Board>", before the value is requested', () => {
    mocks.visible = false;
    const { container } = cell();

    expect(container.querySelector('.fb-shimmer')).not.toBeNull();
    expect(container.textContent).not.toContain('noLabel');
    expect(mocks.requests).toEqual([]);
  });

  it('keeps the shimmer still until the cell is on screen', () => {
    mocks.visible = false;
    const still = cell().container;

    expect(still.querySelector('.fb-relationship-cell__shimmer')).not.toBeNull();
    expect(still.querySelector('.fb-shimmer__shine')).toBeNull();

    mocks.visible = true;

    expect(cell().container.querySelector('.fb-shimmer__shine')).not.toBeNull();
  });

  it('shows a shimmer while loading, then the related title', () => {
    const { container } = cell();

    expect(mocks.requests).toEqual([[{ relationTo: 'boards', value: 7 }]]);
    expect(container.querySelector('.fb-shimmer')).not.toBeNull();

    act(() => mocks.setDocuments({ boards: { 7: null } }));

    expect(container.querySelector('.fb-shimmer')).not.toBeNull();

    act(() => mocks.setDocuments({ boards: { 7: { id: 7, name: 'Kitchens' } } }));

    expect(container.querySelector('.fb-shimmer')).toBeNull();
    expect(container.textContent).toBe('Kitchens');
  });

  it('shows the untitled fallback when the related record is gone', () => {
    mocks.documents = { boards: { 7: false } };
    const { container } = cell();

    expect(container.textContent).toBe('general:untitled - ID: 7');
  });

  it.each([null, undefined, '', []])('renders a real empty (%j) as blank', (cellData) => {
    const { container } = cell({ cellData });

    expect(container.innerHTML).toBe('');
    expect(mocks.requests).toEqual([]);
  });

  it('renders a real empty as a dash in a record', () => {
    const { container } = cell({ cellData: null, empty: 'dash' });

    expect(container.textContent).toBe('—');
  });

  it('requests only the first 3 values and counts the rest', () => {
    const { container } = cell({
      cellData: [1, 2, 3, 4, 5],
      field: { ...board, hasMany: true } as ClientField,
    });

    expect(mocks.requests).toEqual([[1, 2, 3].map((value) => ({ relationTo: 'boards', value }))]);
    expect(container.querySelectorAll('.fb-shimmer')).toHaveLength(3);
    expect(container.textContent).toContain('and 2 more');
  });

  it('skips values another cell already loaded', () => {
    mocks.documents = { boards: { 7: { id: 7, name: 'Kitchens' } } };
    const { container } = cell();

    expect(mocks.requests).toEqual([]);
    expect(container.textContent).toBe('Kitchens');
  });

  it('reads join docs and polymorphic values', () => {
    const join = { name: 'pins', type: 'join', collection: 'pins', on: 'board' };

    cell({ cellData: { docs: [{ id: 3 }, 4] }, field: join as unknown as ClientField });

    cell({
      cellData: { relationTo: 'tags', value: { id: 'a' } },
      field: { ...board, relationTo: ['boards', 'tags'] } as unknown as ClientField,
    });

    expect(mocks.requests).toEqual([
      [
        { relationTo: 'pins', value: 3 },
        { relationTo: 'pins', value: 4 },
      ],
      [{ relationTo: 'tags', value: 'a' }],
    ]);
  });

  it('asks the provider once per cell, so many cells batch into one load', () => {
    const { rerender } = render(
      <>
        {[1, 2, 3, 4].map((id) => (
          <RelationshipCell
            cellData={id}
            collectionSlug="pins"
            field={board}
            key={id}
            rowData={{ id }}
          />
        ))}
      </>,
    );

    rerender(
      <>
        {[1, 2, 3, 4].map((id) => (
          <RelationshipCell
            cellData={id}
            collectionSlug="pins"
            field={board}
            key={id}
            rowData={{ id }}
          />
        ))}
      </>,
    );

    expect(mocks.requests).toHaveLength(4);
    expect(mocks.requests.flat().map(({ value }) => value)).toEqual([1, 2, 3, 4]);
  });

  it('links the cell when the list asks for a link', () => {
    mocks.documents = { boards: { 7: { id: 7, name: 'Kitchens' } } };
    const { container } = cell({ link: true });

    expect(container.querySelector('a')?.getAttribute('href')).toBe('/admin/collections/pins/1');
  });

  it("links into the trash like Payload's DefaultCell in the trash view", () => {
    mocks.documents = { boards: { 7: { id: 7, name: 'Kitchens' } } };
    const { container } = cell({ link: true, viewType: 'trash' });

    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      '/admin/collections/pins/trash/1',
    );
  });
});

describe('RelationshipCell upload titles', () => {
  const thumbnail = {
    name: 'thumbnail',
    type: 'upload',
    label: 'Thumbnail',
    relationTo: 'media',
  } as unknown as ClientField;

  const image = { id: 7, mimeType: 'image/png', name: 'Launch video', url: '/media/7.png' };

  function upload(cellTitle?: boolean, props: Partial<DefaultCellComponentProps> = {}) {
    const field =
      cellTitle === undefined
        ? thumbnail
        : ({ ...thumbnail, admin: { custom: { frogbot: { cellTitle } } } } as ClientField);

    return cell({ field, ...props });
  }

  it('shows the title beside the thumbnail by default', () => {
    mocks.documents = { media: { 7: image } };
    const { container } = upload();

    expect(container.querySelector('img')?.getAttribute('src')).toBe('/media/7.png');
    expect(container.querySelector('.file__filename')?.textContent).toBe('Launch video');
    expect(container.querySelector('.fb-relationship-cell__sr-only')).toBeNull();
  });

  it('shows only the picture with cellTitle: false, keeping the title as its name', () => {
    mocks.documents = { media: { 7: image } };
    const { container } = upload(false);

    expect(container.querySelector('img')?.getAttribute('src')).toBe('/media/7.png');
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(container.querySelector('.file__filename')).toBeNull();
    expect(container.querySelector('.fb-relationship-cell__sr-only')?.textContent).toBe(
      'Launch video',
    );
    expect(container.textContent).toBe('Launch video');
  });

  it('keeps the link and the click with cellTitle: false', () => {
    mocks.documents = { media: { 7: image } };
    const onClick = vi.fn();
    const linked = upload(false, { link: true });

    expect(linked.container.querySelector('a')?.getAttribute('href')).toBe(
      '/admin/collections/pins/1',
    );
    expect(linked.container.querySelector('a')?.textContent).toBe('Launch video');

    const clicked = upload(false, { onClick });

    clicked.container.querySelector('button')?.click();

    expect(onClick).toHaveBeenCalledWith({
      cellData: 7,
      collectionSlug: 'pins',
      rowData: { id: 1 },
    });
  });

  it('shows the title of a file with no picture even with cellTitle: false', () => {
    mocks.documents = { media: { 7: { id: 7, mimeType: 'application/pdf', name: 'Brief' } } };
    const { container } = upload(false);

    expect(container.querySelector('.file__filename')?.textContent).toBe('Brief');
    expect(container.querySelector('.fb-relationship-cell__sr-only')).toBeNull();
  });
});

describe('FieldCell', () => {
  it.each([
    ['relationship', board],
    ['upload', { name: 'photo', type: 'upload', relationTo: 'media' }],
    ['join', { name: 'pins', type: 'join', collection: 'pins', on: 'board' }],
  ])("draws a %s field with the FrogBot cell, never Payload's", (_, field) => {
    const { container } = render(
      <FieldCell
        cellData={{ docs: [] }}
        collectionSlug="pins"
        field={field as unknown as ClientField}
        rowData={{ id: 1 }}
      />,
    );

    expect(container.textContent).not.toContain('payload-default-cell');
  });

  it("keeps Payload's hierarchy cell for a relationship to a hierarchy collection", () => {
    const { container } = render(
      <FieldCell
        cellData={2}
        collectionSlug="pins"
        field={{ ...board, relationTo: 'folders' } as ClientField}
        rowData={{ id: 1 }}
      />,
    );

    expect(container.textContent).toBe('payload-default-cell');
  });
});
