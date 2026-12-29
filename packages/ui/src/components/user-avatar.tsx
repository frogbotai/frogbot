'use client';

import { useEffect, useState } from 'react';

import { Avatar, AvatarFallback, AvatarImage } from './avatar.js';

export type UserAvatarProps = {
  className?: string;
  /**
   * Gives the initials a background from the option palette, picked by this value (such as the
   * user's id), so the same person has the same color everywhere and different people differ.
   */
  colorSeed?: number | string;
  /** The user's email, for Gravatar and for initials when there's no name. */
  email?: string;
  /** Looks the email up on Gravatar, falling back to initials when it has no picture. */
  gravatar?: boolean;
  /** The user's display name, for initials and the image's alt text. */
  name?: string;
  /** Diameter in pixels. Default 24. */
  size?: number;
  /** A picture URL. Takes the place of Gravatar; initials show when it fails to load. */
  src?: string;
};

/** One or two initials: `Colby Gilbert` → `CG`, `ro@example.com` → `R`. */
export function userInitials(name: string | undefined, email?: string): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);

  if (words.length) {
    return words
      .slice(0, 2)
      .map((word) => word[0].toUpperCase())
      .join('');
  }

  return (email?.trim()[0] ?? '?').toUpperCase();
}

const AVATAR_COLORS = ['blue', 'green', 'yellow', 'red', 'pink', 'purple', 'gray'] as const;

/** The option color initials take for a seed: a stable hash, so a user keeps their color. */
export function avatarColor(seed: number | string): (typeof AVATAR_COLORS)[number] {
  let hash = 0;

  for (const char of String(seed)) hash = (hash * 31 + char.charCodeAt(0)) | 0;

  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

async function gravatarURL(email: string, size: number): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;

  const bytes = new TextEncoder().encode(email.trim().toLowerCase());
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

  return `https://gravatar.com/avatar/${hash}?d=404&s=${size * 2}`;
}

/** A round user picture: Gravatar when asked for and found, otherwise initials. */
export function UserAvatar({
  className,
  colorSeed,
  email,
  gravatar,
  name,
  size = 24,
  src: picture,
}: UserAvatarProps) {
  const [found, setSrc] = useState<string>();
  const src = picture ?? found;

  useEffect(() => {
    let current = true;

    if (gravatar && email && !picture) {
      void gravatarURL(email, size).then((url) => {
        if (current) setSrc(url);
      });
    }

    return () => {
      current = false;
    };
  }, [email, gravatar, picture, size]);

  return (
    <Avatar
      className={[
        'fb-user-avatar',
        colorSeed === undefined
          ? undefined
          : `fb-user-avatar--colored fb-user-avatar--${avatarColor(colorSeed)}`,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ fontSize: Math.max(9, Math.round(size * 0.42)), height: size, width: size }}
    >
      {src ? <AvatarImage alt={name ?? email ?? ''} src={src} /> : null}
      <AvatarFallback aria-label={name ?? email}>
        <svg className="fb-user-avatar__initials">
          <text x="50%" y="50%">
            {userInitials(name, email)}
          </text>
        </svg>
      </AvatarFallback>
    </Avatar>
  );
}
