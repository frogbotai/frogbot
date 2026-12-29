'use client';

import { Button } from '@frogbotai/ui';
import { useId, useState } from 'react';

import { fieldRefusal, type FormFieldInfo } from '../definition.js';
import type { FormMode } from '../types.js';

export function AddQuestion({
  collection,
  fields,
  mode,
  onAdd,
  readOnly,
  used,
}: {
  collection: string;
  fields: FormFieldInfo[];
  mode: FormMode;
  onAdd: (name: string) => void;
  readOnly?: boolean;
  used: Set<string>;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const unused = fields.filter(({ name }) => !used.has(name));
  const usable = unused.filter((field) => !fieldRefusal(field, mode));
  const refused = unused.filter((field) => fieldRefusal(field, mode));
  const anyUsable = fields.some((field) => !fieldRefusal(field, mode));

  return (
    <div className="fb-form-builder__add">
      <Button
        aria-controls={listId}
        aria-expanded={open}
        disabled={readOnly}
        onClick={() => setOpen(!open)}
        size="sm"
        type="button"
        variant="outline"
      >
        Add question
      </Button>
      {open && (
        <div className="fb-form-builder__picker" id={listId}>
          {!anyUsable && (
            <p className="fb-form-builder__note">
              No field of {collection} can be a question. Add one in config.
            </p>
          )}
          {anyUsable && usable.length === 0 && (
            <p className="fb-form-builder__note">Every usable field is on the form.</p>
          )}
          <ul className="fb-form-builder__choices">
            {usable.map((field) => (
              <li key={field.name}>
                <button
                  className="fb-form-builder__choice fb-slide-right-1"
                  onClick={() => {
                    onAdd(field.name);
                    setOpen(false);
                  }}
                  type="button"
                >
                  <span className="fb-form-builder__choice-label">{field.label}</span>
                  <span className="fb-form-builder__type">{field.type}</span>
                  {field.required && <span className="fb-form-builder__required">Required</span>}
                </button>
              </li>
            ))}
            {refused.map((field) => (
              <li
                className="fb-form-builder__choice fb-form-builder__choice--refused"
                key={field.name}
              >
                <span className="fb-form-builder__choice-label">{field.label}</span>
                <span className="fb-form-builder__type">{field.type}</span>
                <span className="fb-form-builder__reason">
                  {field.label} {fieldRefusal(field, mode)}.
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
