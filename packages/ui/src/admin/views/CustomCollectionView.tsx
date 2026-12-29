import { RenderServerComponent } from '@payloadcms/ui/elements/RenderServerComponent';
import type { AdminViewServerProps } from 'payload';
import { formatAdminURL } from 'payload/shared';

import { findActiveView, withPageProps } from './collectionViews.js';
import { CollectionViewShell } from './CollectionViewShell.js';
import { RecordPanelRoot } from './panel/RecordPanelRoot.client.js';
import { redirectRecordParam } from './panel/redirectRecord.js';

export async function CustomCollectionView(input: AdminViewServerProps) {
  const props = await withPageProps(input);
  const active = await findActiveView(props, 'custom');
  if (!active?.view.component) return props.server.notFound();

  const { view, views } = active;
  const content = RenderServerComponent({
    Component: view.component,
    importMap: props.importMap,
    serverProps: props,
  });

  if (view.shell === false) {
    redirectRecordParam({
      collectionConfig: props.collectionConfig!,
      collections: props.initPageResult.req.payload.config.collections,
      record: props.initPageResult.req.query?.record,
      redirect: (path) =>
        props.server.redirect(
          formatAdminURL({ adminRoute: props.clientConfig.routes.admin, path }),
        ),
    });

    return (
      <RecordPanelRoot collectionSlug={props.collectionConfig!.slug}>{content}</RecordPanelRoot>
    );
  }

  return (
    <CollectionViewShell {...props} view={view} views={views}>
      {content}
    </CollectionViewShell>
  );
}
