import { PageLocaleProvider } from '@payloadcms/ui';
import { RenderServerComponent } from '@payloadcms/ui/elements/RenderServerComponent';
import { getDocumentPermissions } from '@payloadcms/ui/utilities/getDocumentPermissions';
import { renderDocumentHandler } from '@payloadcms/ui/views/Document/handleServerFunction';
import {
  canAccessAdmin,
  type Data,
  type Field,
  type FormState,
  type PayloadComponent,
  type PayloadRequest,
  type SanitizedCollectionConfig,
  type ServerFunction,
} from 'payload';
import {
  hasAutosaveEnabled,
  hasDraftsEnabled,
  isReactServerComponentOrFunction,
} from 'payload/shared';
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';

import { getPanelComponents } from './config.js';
import { PanelJoinField } from './PanelJoinField.client.js';
import { PanelFieldsBridge } from './panelOverlay.client.js';
import { PanelRecordChanges } from './PanelRecordChanges.client.js';
import { PanelRelationshipLinks } from './PanelRelationshipLinks.client.js';
import { PanelBridge, PanelClientSlot, PanelFooter, PanelHeader } from './PanelSlots.client.js';
import { PanelUploadField } from './PanelUploadField.client.js';
import { RecordPanelHeader } from './RecordPanelHeader.client.js';
import { RecordPanelProperties } from './RecordPanelProperties.client.js';
import { RecordPanelTitle } from './RecordPanelTitle.client.js';

/** The FrogBot server function that renders the record side panel. */
export const RENDER_RECORD_PANEL = 'frogbot-render-record-panel';

export type RenderRecordPanelArgs = {
  collectionSlug: string;
  /** The panel sits inside another side panel, such as the chat's, whose own guard asks about unsaved edits. */
  embedded?: boolean;
  id?: number | string;
  initialData?: Data;
  /**
   * Opens in Live Preview, where the collection has it, for this render only, as when the agent
   * opened the record. Payload saves the person's choice only when they switch, so it stays.
   */
  livePreview?: boolean;
};

export type RenderRecordPanelResult =
  | { notFound: true; trashed?: boolean }
  | {
      /** The draft Payload created on opening a new record of an autosave collection. */
      created?: number | string;
      data: Data;
      notFound?: false;
      Panel: ReactNode;
    };

type Slot = PayloadComponent | PayloadComponent[] | undefined;

type Slots = { AfterFields: ReactNode; BeforeFields: ReactNode };

function fieldPaths(
  collection: SanitizedCollectionConfig,
  match: (field: Field) => boolean,
): string[] {
  const walk = (fields: Field[], parent: string): string[] =>
    fields.flatMap((field) => {
      const path = 'name' in field && field.name ? `${parent}${field.name}` : undefined;

      if (field.type === 'tabs') {
        return field.tabs.flatMap((tab) =>
          walk(tab.fields, 'name' in tab && tab.name ? `${parent}${tab.name}.` : parent),
        );
      }

      if (field.type === 'group' || field.type === 'row' || field.type === 'collapsible') {
        return walk(field.fields, path ? `${path}.` : parent);
      }

      return path && match(field) ? [path] : [];
    });

  return walk(collection.fields, '');
}

/**
 * The paths of the joins whose related collection is the panel's own and that set no `Field`
 * component, through named groups and tabs and unnamed containers. Joins can't sit in arrays or
 * blocks.
 */
export function sameCollectionJoins(collection: SanitizedCollectionConfig): string[] {
  return fieldPaths(
    collection,
    (field) =>
      field.type === 'join' &&
      field.collection === collection.slug &&
      !field.admin?.components?.Field,
  );
}

/**
 * The paths of the upload fields to one collection that set no `Field` component and aren't
 * hidden, outside arrays and blocks.
 */
export function panelUploads(collection: SanitizedCollectionConfig): string[] {
  return fieldPaths(
    collection,
    (field) =>
      field.type === 'upload' &&
      typeof field.relationTo === 'string' &&
      !field.admin?.hidden &&
      !field.admin?.components?.Field,
  );
}

type PanelFields = { joins: string[]; uploads: string[] };

function withPanelFields(
  state: FormState | undefined,
  { joins, uploads }: PanelFields,
): FormState | undefined {
  if (!state || (!joins.length && !uploads.length)) return state;

  const next = { ...state };
  const swap = (path: string, Field: ReactNode) => {
    if (!next[path]) return;

    next[path] = {
      ...next[path],
      customComponents: { ...next[path].customComponents, Field },
    };
  };

  for (const path of joins) swap(path, <PanelJoinField path={path} />);

  for (const path of uploads) swap(path, <PanelUploadField path={path} />);

  return next;
}

type LivePreviewProps = {
  children?: ReactNode;
  isLivePreviewEnabled?: boolean;
  isLivePreviewing?: boolean;
  url?: unknown;
};

function inPreview(node: ReactNode, depth = 0): ReactNode {
  if (!isValidElement<LivePreviewProps>(node)) return node;

  const { children, isLivePreviewEnabled, url } = node.props;

  if ('isLivePreviewing' in node.props) {
    return isLivePreviewEnabled && url ? cloneElement(node, { isLivePreviewing: true }) : node;
  }

  if (depth === 2 || children === undefined) return node;

  return cloneElement(
    node,
    undefined,
    Array.isArray(children)
      ? children.map((child: ReactNode) => inPreview(child, depth + 1))
      : inPreview(children, depth + 1),
  );
}

function withSlots(
  Document: ReactNode,
  slots: Slots,
  fields: PanelFields,
  embedded: boolean,
): ReactNode {
  if (!isValidElement<{ children?: ReactNode; initialState?: FormState }>(Document)) {
    return Document;
  }

  if (Document.type === PageLocaleProvider) {
    return cloneElement(
      Document,
      undefined,
      withSlots(Document.props.children, slots, fields, embedded),
    );
  }

  return cloneElement(Document as ReactElement<Record<string, unknown>>, {
    ...slots,
    ...(embedded ? { disableLeaveWithoutSaving: true } : {}),
    initialState: withPanelFields(Document.props.initialState, fields),
  });
}

async function publishButton({
  collection,
  data,
  id,
  importMap,
  req,
  serverProps,
}: {
  collection: SanitizedCollectionConfig;
  data: Data;
  id?: number | string;
  importMap: Parameters<typeof RenderServerComponent>[0]['importMap'];
  req: PayloadRequest;
  serverProps: Record<string, unknown>;
}): Promise<ReactNode> {
  if (!hasDraftsEnabled(collection)) return null;

  const Component = collection.admin.components?.edit?.PublishButton;

  if (!Component) return null;

  const { hasSavePermission } = await getDocumentPermissions({
    id,
    collectionConfig: collection,
    data,
    req,
  });

  if (!hasSavePermission) return null;

  return RenderServerComponent({ Component, importMap, key: 'publish', serverProps });
}

/**
 * Renders the record panel: Payload's own edit view from `renderDocument`, with the panel's
 * header, title, properties and slots placed inside its form through `BeforeFields` and
 * `AfterFields`, so they read Payload's form and document state. The `footer` slot renders there
 * too, and is portalled under the scrolling body. Joins to the panel's own collection render as
 * `PanelJoinField`, and upload fields as `PanelUploadField`, through the form state's
 * `customComponents`, which Payload renders before its own field; the edit page and drawers never
 * pass through here, so they keep Payload's join table and upload box. A relationship chip's open
 * button pushes the related record onto the panel's stack (`PanelRelationshipLinks`). A
 * missing or unreadable record comes back as `notFound`, with `trashed` when the reader can still
 * read it in the collection's trash. A new record of an autosave collection comes back as
 * `created`, the id of the draft Payload creates on open. With `livePreview`, the panel starts in
 * Live Preview where the collection has it.
 */
export const renderRecordPanelHandler: ServerFunction<
  RenderRecordPanelArgs,
  Promise<RenderRecordPanelResult>
> = async (args) => {
  const {
    collectionSlug,
    embedded = false,
    importMap,
    initialData,
    livePreview = false,
    permissions,
    req,
  } = args;

  let id = args.id;
  const collection = req.payload.collections[collectionSlug]?.config;

  if (!collection || !req.user) return { notFound: true };

  await canAccessAdmin({ req });

  if (id !== undefined) {
    const doc = await req.payload.findByID({
      id,
      collection: collectionSlug,
      depth: 0,
      disableErrors: true,
      overrideAccess: false,
      req,
      trash: false,
    });

    if (!doc) {
      const trashed =
        collection.trash &&
        (await req.payload.findByID({
          id,
          collection: collectionSlug,
          depth: 0,
          disableErrors: true,
          overrideAccess: false,
          req,
          trash: true,
        }));

      return trashed && trashed.deletedAt ? { notFound: true, trashed: true } : { notFound: true };
    }

    id = (doc as Data).id as number | string;
  }

  const components = getPanelComponents(collection);
  const clientProps = { collectionSlug, id: id ?? '' };

  const render = (Component: Slot, key?: string): ReactNode => {
    if (!Component) return null;
    if (Array.isArray(Component)) {
      return Component.map((item, index) => render(item, `${key ?? 'slot'}-${index}`));
    }

    const node = RenderServerComponent({ clientProps, Component, importMap, key, serverProps });
    const type = isValidElement(node) ? node.type : undefined;

    return typeof type === 'function' && !isReactServerComponentOrFunction(type) ? (
      <PanelClientSlot key={key}>{node}</PanelClientSlot>
    ) : (
      node
    );
  };

  let serverProps: Record<string, unknown> = {
    i18n: req.i18n,
    id,
    payload: req.payload,
    permissions,
    req,
    user: req.user,
  };

  if (components.Component) {
    const doc =
      id === undefined
        ? (initialData ?? {})
        : await req.payload.findByID({
            id,
            collection: collectionSlug,
            depth: 0,
            overrideAccess: false,
            req,
          });

    serverProps = { ...serverProps, doc };

    return { data: doc, Panel: render(components.Component, 'panel') };
  }

  const { data, Document } = await renderDocumentHandler({
    ...args,
    collectionSlug,
    docID: id as number | string,
    drawerSlug: 'fb-record-panel',
    initialData,
    redirectAfterCreate: false,
    redirectAfterDelete: false,
    redirectAfterDuplicate: false,
    redirectAfterRestore: false,
  });

  serverProps = { ...serverProps, doc: data };

  const publish = components.Header
    ? null
    : await publishButton({ id, collection, data, importMap, req, serverProps });

  const BeforeFields = (
    <>
      <PanelBridge />
      <PanelFieldsBridge />
      <PanelRecordChanges />
      <PanelRelationshipLinks />
      <PanelHeader>
        {components.Header ? (
          render(components.Header, 'header')
        ) : (
          <RecordPanelHeader actions={render(components.actions, 'action')} publish={publish} />
        )}
      </PanelHeader>
      <RecordPanelTitle />
      {render(components.beforeFields, 'before')}
      <RecordPanelProperties />
    </>
  );

  const AfterFields = (
    <>
      {components.afterFields ? (
        <div className="fb-record-panel__after-fields">
          {render(components.afterFields, 'after')}
        </div>
      ) : null}
      {components.footer ? <PanelFooter>{render(components.footer, 'footer')}</PanelFooter> : null}
    </>
  );

  const created =
    id === undefined && hasAutosaveEnabled(collection) && data?.id !== undefined && data.id !== null
      ? (data.id as number | string)
      : undefined;

  return {
    created,
    data,
    Panel: withSlots(
      livePreview ? inPreview(Document) : Document,
      { AfterFields, BeforeFields },
      { joins: sameCollectionJoins(collection), uploads: panelUploads(collection) },
      embedded,
    ),
  };
};
