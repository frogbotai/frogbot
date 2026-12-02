import type { HTMLAttributes, ReactNode } from 'react';

export interface MessageProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role'> {
  actions?: ReactNode;
  role: 'system' | 'user' | 'assistant';
}

export function Message({ actions, children, className, role, ...props }: MessageProps) {
  return (
    <div
      className={`fb-message fb-message--${role}${className ? ` ${className}` : ''}`}
      data-message
      data-role={role}
      {...props}
    >
      <div className={`fb-message__body${role === 'user' ? ' fb-message__body--user' : ''}`}>
        <div
          className={`fb-message__content${role === 'user' ? ' fb-message__content--user' : ''}`}
        >
          {children}
        </div>
        {actions && <div className="fb-message__actions">{actions}</div>}
      </div>
    </div>
  );
}
