/** One record changed: Payload's `DocumentEvent` fields without `doc`, with `entitySlug` named `collection`. Delete events carry the time of the delete. */
export type RecordChange = {
  collection: string;
  id: number | string;
  operation: 'create' | 'delete' | 'update';
  updatedAt: string;
};
