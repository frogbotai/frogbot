'use client';

import './index.css';

import {
  toast,
  useConfig,
  useDocumentInfo,
  useField,
  useFormFields,
  withCondition,
} from '@payloadcms/ui';
import { AVATAR_URL_FIELD } from 'frogbot/fields';
import type { UploadFieldClientProps } from 'payload';
import { formatAdminURL } from 'payload/shared';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';

import { Button } from '../../../components/button.js';
import { UserAvatar } from '../../../components/user-avatar.js';
import { useUserAvatar } from '../../utilities/useUserAvatar.js';
import { isKindReadOnly } from '../kind.js';
import { KindFieldLayout } from '../KindFieldLayout/index.client.js';

type Id = number | string;

type FileDoc = { id?: Id; thumbnailURL?: unknown; url?: unknown };

function pictureURL(file: FileDoc | undefined): null | string {
  for (const value of [file?.thumbnailURL, file?.url]) {
    if (typeof value === 'string' && value) return value;
  }

  return null;
}

function toId(value: unknown): Id | undefined {
  if (typeof value === 'number' || (typeof value === 'string' && value)) return value;
  if (value && typeof value === 'object' && 'id' in value) return toId(value.id);

  return undefined;
}

async function errorOf(response: Response): Promise<string> {
  const body = (await response.json().catch(() => undefined)) as
    { errors?: { message?: string }[]; message?: string } | undefined;

  return body?.errors?.[0]?.message ?? body?.message ?? 'The photo could not be uploaded.';
}

function AvatarFieldComponent(props: UploadFieldClientProps) {
  const { field, path: pathFromProps } = props;
  const { config, getEntityConfig } = useConfig();
  const { collectionSlug, id } = useDocumentInfo();
  const picture = useUserAvatar();
  const { customComponents, disabled, path, setValue, showError, value } = useField<unknown>({
    potentiallyStalePath: pathFromProps,
  });

  const readOnly = isKindReadOnly(props) || disabled;
  const relationTo = field.relationTo as string;
  const titleField = collectionSlug
    ? getEntityConfig({ collectionSlug })?.admin?.useAsTitle
    : undefined;

  const email = useFormFields(([fields]) => fields.email?.value);
  const title = useFormFields(([fields]) => (titleField ? fields[titleField]?.value : undefined));
  const savedURL = useFormFields(([fields]) => fields[AVATAR_URL_FIELD]?.initialValue);
  const savedId = useFormFields(([fields]) => toId(fields[path]?.initialValue));

  const fileId = toId(value);
  const [urls, setUrls] = useState<Record<string, null | string>>({});
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const requested = useRef(new Set<string>());
  const api = config.routes.api;

  const known =
    fileId === undefined
      ? undefined
      : (urls[String(fileId)] ??
        (fileId === savedId && typeof savedURL === 'string' ? savedURL : undefined));

  useEffect(() => {
    if (fileId === undefined || known !== undefined || requested.current.has(String(fileId))) {
      return;
    }

    requested.current.add(String(fileId));

    void fetch(formatAdminURL({ apiRoute: api, path: `/${relationTo}/${fileId}?depth=0` }), {
      credentials: 'include',
    })
      .then((response) => (response.ok ? (response.json() as Promise<FileDoc>) : undefined))
      .then((file) => setUrls((all) => ({ ...all, [String(fileId)]: pictureURL(file) })))
      .catch(() => undefined);
  }, [api, fileId, known, relationTo]);

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Pick an image file.');

      return;
    }

    const body = new FormData();

    body.append('file', file);
    setUploading(true);

    try {
      const response = await fetch(formatAdminURL({ apiRoute: api, path: `/${relationTo}` }), {
        body,
        credentials: 'include',
        method: 'POST',
      });

      if (!response.ok) {
        toast.error(await errorOf(response));

        return;
      }

      const { doc } = (await response.json()) as { doc: FileDoc };

      if (doc.id === undefined) return;

      setUrls((all) => ({ ...all, [String(doc.id)]: pictureURL(doc) }));
      setValue(doc.id);
    } catch {
      toast.error('The photo could not be uploaded.');
    } finally {
      setUploading(false);
    }
  };

  const name = typeof title === 'string' && title && titleField !== 'email' ? title : undefined;
  const has = fileId !== undefined;

  return (
    <KindFieldLayout
      base="upload"
      className="avatar-field"
      customComponents={customComponents}
      field={field}
      labelAs="span"
      path={path}
      readOnly={readOnly}
      showError={showError}
    >
      <div className="avatar-field__control">
        <UserAvatar
          {...picture({ avatarURL: has ? known : undefined, email, id })}
          name={name}
          size={64}
        />
        {readOnly ? null : (
          <div className="avatar-field__actions">
            <input
              accept="image/*"
              aria-label={has ? 'Change photo' : 'Upload photo'}
              className="avatar-field__input"
              onChange={(event) => void upload(event)}
              ref={input}
              type="file"
            />
            <Button
              disabled={uploading}
              onClick={() => input.current?.click()}
              size="sm"
              type="button"
              variant="outline"
            >
              {uploading ? 'Uploading…' : has ? 'Change' : 'Upload'}
            </Button>
            {has ? (
              <Button
                disabled={uploading}
                onClick={() => setValue(null)}
                size="sm"
                type="button"
                variant="ghost"
              >
                Remove
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </KindFieldLayout>
  );
}

export const AvatarField = withCondition(AvatarFieldComponent);
