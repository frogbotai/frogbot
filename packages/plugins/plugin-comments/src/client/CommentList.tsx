'use client';

import {
  type JSXConvertersFunction,
  MentionJSXConverter,
  RichText,
} from '@frogbotai/richtext-lexical/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  resolveUserAvatar,
  UserAvatar,
} from '@frogbotai/ui';
import { MoreHorizontalIcon } from '@frogbotai/ui/icons';
import { type ComponentProps, type ReactNode, useState } from 'react';

import { type CommentAgent, type CommentItem, formatWhen } from '../shared.js';
import { CommentEditor } from './CommentEditor.js';

type Data = ComponentProps<typeof RichText>['data'];

/** Props for `CommentList`. */
export type CommentListProps = {
  /** Pictures from a custom `admin.avatar` component, rendered on the server, by author id. */
  avatars?: Record<string, ReactNode>;
  comments: CommentItem[];
  /** Asks Gravatar for authors with no photo and none in `avatars`; otherwise they get initials. */
  gravatar?: boolean;
  /** Called when the author deletes their comment. Omit it to hide Delete. */
  onDelete?: (id: CommentItem['id']) => void;
  /** Saves the author's edit; resolves `true` when saved. Omit it to hide Edit. */
  onEdit?: (id: CommentItem['id'], body: unknown) => Promise<boolean>;
  /** The body field to edit in, `collection.comments.body_0`. Needed for Edit. */
  schemaPath?: string;
  /** The signed-in user's id: only their own comments can be edited or deleted. */
  userId?: number | string;
};

const converters: JSXConvertersFunction = ({ defaultConverters }) => ({
  ...defaultConverters,
  ...MentionJSXConverter,
});

const full = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

type RowProps = Omit<CommentListProps, 'comments'> & { comment: CommentItem };

function AgentStatus({ agent }: { agent: CommentAgent }) {
  if (agent.status === 'done') return null;

  const chat = agent.link ? (
    <a className="fb-comments__chat" href={agent.link}>
      Open chat
    </a>
  ) : null;

  if (agent.status === 'working') {
    return (
      <p className="fb-comments__status" role="status">
        {agent.name} is working… {chat}
      </p>
    );
  }

  if (agent.status === 'needs-you') {
    return (
      <p className="fb-comments__status fb-comments__status--needs-you" role="status">
        {agent.name} needs you. {chat}
      </p>
    );
  }

  return (
    <p className="fb-comments__status fb-comments__status--failed" role="status">
      {agent.name} couldn't answer. {chat}
    </p>
  );
}

function CommentRow({
  avatars,
  comment,
  gravatar,
  onDelete,
  onEdit,
  schemaPath,
  userId,
}: RowProps) {
  const [editing, setEditing] = useState(false);
  const { agent } = comment;
  const own = userId !== undefined && String(comment.authorId) === String(userId);
  const avatar = agent ? (
    <UserAvatar name={agent.name} size={24} />
  ) : (
    (avatars?.[String(comment.authorId)] ?? (
      <UserAvatar
        {...resolveUserAvatar({
          avatar: gravatar ? 'gravatar' : 'default',
          user: {
            avatarURL: comment.authorAvatarURL,
            email: comment.authorEmail,
            id: comment.authorId,
          },
        })}
        name={comment.authorName}
        size={24}
      />
    ))
  );

  return (
    <li className="fb-comments__item">
      <span className="fb-comments__avatar">{avatar}</span>
      <div className="fb-comments__main">
        <div className="fb-comments__meta">
          <strong>{agent ? agent.name : comment.authorName}</strong>
          {agent ? <span className="fb-comments__asked">asked by {comment.authorName}</span> : null}
          <span aria-hidden>·</span>
          <time
            dateTime={comment.createdAt}
            suppressHydrationWarning
            title={full.format(new Date(comment.createdAt))}
          >
            {formatWhen(comment.createdAt)}
          </time>
          {comment.edited ? <span className="fb-comments__edited">(edited)</span> : null}
          {own && !editing && (onEdit || onDelete) ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Comment options"
                className="fb-comments__menu fb-slide-up-1"
              >
                <MoreHorizontalIcon aria-hidden size={16} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {onEdit && schemaPath && !agent ? (
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    Edit comment
                  </DropdownMenuItem>
                ) : null}
                {onDelete ? (
                  <DropdownMenuItem
                    className="fb-comments__danger"
                    onSelect={() => onDelete(comment.id)}
                  >
                    Delete comment
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {editing && onEdit && schemaPath ? (
          <CommentEditor
            initial={comment.body}
            onCancel={() => setEditing(false)}
            onSubmit={async (body) => {
              const saved = await onEdit(comment.id, body);

              if (saved) setEditing(false);

              return saved;
            }}
            schemaPath={schemaPath}
            submitLabel="Save"
          />
        ) : agent && agent.status !== 'done' && agent.status !== 'failed' ? (
          <AgentStatus agent={agent} />
        ) : (
          <>
            {agent ? <AgentStatus agent={agent} /> : null}
            <RichText
              className="fb-comments__body"
              converters={converters}
              data={comment.body as Data}
            />
          </>
        )}
      </div>
    </li>
  );
}

/**
 * Comments, oldest first: each with the author's picture and name, when it was posted, whether
 * it was edited, and its rich text with mentions. The author can edit or delete their own.
 */
export function CommentList({ comments, ...props }: CommentListProps) {
  if (!comments.length) return <p className="fb-comments__empty">No comments yet.</p>;

  return (
    <ol className="fb-comments__list">
      {comments.map((comment) => (
        <CommentRow comment={comment} key={comment.id} {...props} />
      ))}
    </ol>
  );
}
