import type { HTMLAttributes, ReactNode } from 'react';

export interface MessageProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role'> {
  actions?: ReactNode;
  /** Sent attachments rendered outside and above the message content bubble. */
  attachments?: ReactNode;
  role: 'system' | 'user' | 'assistant';
}

export function Message({
  actions,
  attachments,
  children,
  className,
  role,
  ...props
}: MessageProps) {
  const hasContent =
    children !== null && children !== undefined && children !== false && children !== '';

  return (
    <div
      className={`fb-message fb-message--${role}${className ? ` ${className}` : ''}`}
      data-message
      data-role={role}
      {...props}
    >
      <div className={`fb-message__body${role === 'user' ? ' fb-message__body--user' : ''}`}>
        {attachments && (
          <div className="fb-message__attachments" data-message-attachments="">
            {attachments}
          </div>
        )}
        {(!attachments || hasContent) && (
          <div
            className={`fb-message__content${role === 'user' ? ' fb-message__content--user' : ''}`}
          >
            {children}
          </div>
        )}
        {actions && <div className="fb-message__actions">{actions}</div>}
      </div>
    </div>
  );
}
