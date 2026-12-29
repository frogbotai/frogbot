'use client';

import { useConfig } from '@frogbotai/ui/admin';

import type { CommentsTarget } from '../shared.js';
import { CommentEditor } from './CommentEditor.js';
import { saveComment } from './saveComment.js';

/** Props for `CommentBox`. */
export type CommentBoxProps = {
  /** Called after a comment is saved. */
  onPosted?: () => void;
  /** The comments collection's body field for this record's collection, `collection.comments.body_0`. */
  schemaPath: string;
  target: CommentsTarget;
};

/** A rich text box that adds a comment to a record through the comments API. */
export function CommentBox({ onPosted, schemaPath, target }: CommentBoxProps) {
  const { config } = useConfig();

  const post = async (body: unknown) => {
    const saved = await saveComment({
      data: { body, collection: target.collection, documentId: String(target.documentId) },
      method: 'POST',
      url: `${config.routes.api}/${target.commentsSlug}`,
    });

    if (saved) onPosted?.();

    return saved;
  };

  return (
    <div className="fb-comments__box">
      <CommentEditor compact onSubmit={post} schemaPath={schemaPath} submitLabel="Comment" />
    </div>
  );
}
