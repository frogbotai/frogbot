'use client';

import { useField, useForm, useFormFields } from '@payloadcms/ui';
import type { NumberFieldClientProps, NumberFieldValidation, Validate } from 'payload';
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';

/**
 * A number field typed as text, such as `1:30`: text that can't be read is held as typed, and
 * shows `message`.
 */
export function useParsedInput({
  format,
  message,
  parse,
  props,
}: {
  format: (value: unknown) => string;
  message: string;
  parse: (text: string) => number | null | undefined;
  props: NumberFieldClientProps;
}) {
  const { validate } = props;
  const { max, min, required } = props.field;
  const dispatchField = useFormFields(([, dispatch]) => dispatch);
  const { setModified } = useForm();

  const memoizedValidate: Validate = useCallback(
    (value, options) => {
      if (typeof value === 'string') return message;

      if (typeof validate !== 'function') return true;

      return validate(
        value as number,
        {
          ...options,
          max,
          min,
          required,
        } as Parameters<NumberFieldValidation>[1],
      );
    },
    [max, message, min, required, validate],
  );

  const { customComponents, disabled, formSubmitted, path, setValue, showError, value } = useField<
    number | null | string
  >({
    potentiallyStalePath: props.path,
    validate: memoizedValidate,
  });

  const [text, setText] = useState(() => format(value));
  const [heldShown, setHeldShown] = useState(false);
  const written = useRef<unknown>(value);

  useEffect(() => {
    if (value === written.current) return;

    const wasHeld = typeof written.current === 'string';

    written.current = value;
    setText(format(value));
    setHeldShown(false);

    if (wasHeld) setValue(value, true);
  }, [format, setValue, value]);

  const onChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const next = event.target.value;
      const parsed = parse(next);

      setText(next);

      if (parsed === undefined) {
        written.current = next;

        dispatchField({
          type: 'UPDATE',
          disableFormData: true,
          path,
          validate: memoizedValidate,
          value: next,
        });

        setModified(true);

        return;
      }

      written.current = parsed;
      setHeldShown(false);
      setValue(parsed);
    },
    [dispatchField, memoizedValidate, parse, path, setModified, setValue],
  );

  const onBlur = useCallback(() => {
    const parsed = parse(text);

    if (parsed === undefined) {
      setHeldShown(true);

      return;
    }

    setText(format(parsed));
  }, [format, parse, text]);

  const heldError = parse(text) === undefined && (heldShown || formSubmitted);

  return {
    customComponents,
    disabled,
    errorMessage: heldError ? message : undefined,
    onBlur,
    onChange,
    path,
    showError: showError || heldError,
    text,
    value,
  };
}
