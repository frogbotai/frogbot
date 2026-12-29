import type * as Payload from 'payload';
import type { ClientField } from 'payload';

import type { FrogBotRequest } from '../types/request.js';

type WithoutPayload<T> = Omit<T, 'payload'>;

type WithoutPayloadOrGlobal<T> = Omit<T, 'globalConfig' | 'payload'>;

export type InitPageResult = Omit<Payload.InitPageResult, 'globalConfig' | 'req'> & {
  req: FrogBotRequest;
};

export type AdminViewServerPropsOnly = Omit<
  Payload.AdminViewServerPropsOnly,
  'globalConfig' | 'initPageResult' | 'payload'
> & {
  readonly initPageResult: InitPageResult;
};

export type AdminViewServerProps = Payload.AdminViewClientProps & AdminViewServerPropsOnly;

export type DocumentViewServerPropsOnly = Omit<
  Payload.DocumentViewServerPropsOnly,
  'initPageResult' | 'payload'
> & {
  initPageResult: InitPageResult;
};

export type DocumentViewServerProps = Payload.DocumentViewClientProps & DocumentViewServerPropsOnly;

export type DocumentTabServerPropsOnly = Omit<
  Payload.DocumentTabServerPropsOnly,
  'globalConfig' | 'payload' | 'req'
> & {
  readonly req: FrogBotRequest;
};

export type DocumentTabServerProps = Payload.DocumentTabClientProps & DocumentTabServerPropsOnly;

export type DocumentTabCondition = (
  args: Omit<Parameters<Payload.DocumentTabCondition>[0], 'globalConfig' | 'req'> & {
    req: FrogBotRequest;
  },
) => boolean;

export type DocumentTabConfig = Omit<Payload.DocumentTabConfig, 'condition'> & {
  readonly condition?: DocumentTabCondition;
};

export type RootComponentServerProps = WithoutPayload<Payload.ServerProps> & {
  readonly req?: FrogBotRequest;
};

export type ListViewServerPropsOnly = WithoutPayload<Payload.ListViewServerPropsOnly>;

export type ListViewServerProps = Payload.ListViewClientProps & ListViewServerPropsOnly;

export type BeforeListServerPropsOnly = WithoutPayload<Payload.BeforeListServerPropsOnly>;

export type BeforeListServerProps = Payload.BeforeListClientProps & BeforeListServerPropsOnly;

export type BeforeListTableServerPropsOnly = WithoutPayload<Payload.BeforeListTableServerPropsOnly>;

export type BeforeListTableServerProps = Payload.BeforeListTableClientProps &
  BeforeListTableServerPropsOnly;

export type AfterListServerPropsOnly = WithoutPayload<Payload.AfterListServerPropsOnly>;

export type AfterListServerProps = Payload.AfterListClientProps & AfterListServerPropsOnly;

export type AfterListTableServerPropsOnly = WithoutPayload<Payload.AfterListTableServerPropsOnly>;

export type AfterListTableServerProps = Payload.AfterListTableClientProps &
  AfterListTableServerPropsOnly;

export type BeforeDocumentControlsServerPropsOnly =
  WithoutPayloadOrGlobal<Payload.BeforeDocumentControlsServerPropsOnly>;

export type BeforeDocumentControlsServerProps = Payload.BeforeDocumentControlsClientProps &
  BeforeDocumentControlsServerPropsOnly;

export type ViewDescriptionServerPropsOnly =
  WithoutPayloadOrGlobal<Payload.ViewDescriptionServerPropsOnly>;

export type ViewDescriptionServerProps = Payload.ViewDescriptionClientProps &
  ViewDescriptionServerPropsOnly;

export type EditMenuItemsServerPropsOnly = WithoutPayload<Payload.EditMenuItemsServerPropsOnly>;

export type EditMenuItemsServerProps = Payload.EditMenuItemsClientProps &
  EditMenuItemsServerPropsOnly;

export type PreviewButtonServerPropsOnly = WithoutPayload<Payload.PreviewButtonServerPropsOnly>;

export type PreviewButtonServerProps = Payload.PreviewButtonClientProps &
  PreviewButtonServerPropsOnly;

export type PublishButtonServerPropsOnly = WithoutPayload<Payload.PublishButtonServerPropsOnly>;

export type PublishButtonServerProps = Payload.PublishButtonClientProps &
  PublishButtonServerPropsOnly;

export type SaveButtonServerPropsOnly = WithoutPayload<Payload.SaveButtonServerPropsOnly>;

export type SaveButtonServerProps = Payload.SaveButtonClientProps & SaveButtonServerPropsOnly;

export type SaveDraftButtonServerPropsOnly = WithoutPayload<Payload.SaveDraftButtonServerPropsOnly>;

export type SaveDraftButtonServerProps = Payload.SaveDraftButtonClientProps &
  SaveDraftButtonServerPropsOnly;

export type UnpublishButtonServerPropsOnly = WithoutPayload<Payload.UnpublishButtonServerPropsOnly>;

export type UnpublishButtonServerProps = Payload.UnpublishButtonClientProps &
  UnpublishButtonServerPropsOnly;

export type DefaultServerCellComponentProps<
  TField extends ClientField = ClientField,
  TCellData = Payload.Document,
> = Omit<Payload.DefaultServerCellComponentProps<TField, TCellData>, 'payload'>;

export type {
  AdminViewClientProps,
  AfterListClientProps,
  AfterListTableClientProps,
  BeforeDocumentControlsClientProps,
  BeforeListClientProps,
  BeforeListTableClientProps,
  DefaultCellComponentProps,
  DocumentSubViewTypes,
  DocumentTabClientProps,
  DocumentViewClientProps,
  EditMenuItemsClientProps,
  EditViewProps,
  ListViewClientProps,
  ListViewSlots,
  ListViewSlotSharedClientProps,
  PreviewButtonClientProps,
  PublishButtonClientProps,
  RenderDocumentVersionsProperties,
  SaveButtonClientProps,
  SaveDraftButtonClientProps,
  UnpublishButtonClientProps,
  ViewDescriptionClientProps,
  ViewTypes,
} from 'payload';
