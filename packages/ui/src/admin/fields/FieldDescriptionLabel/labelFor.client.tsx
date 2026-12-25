'use client';

import { createContext, useContext } from 'react';

/**
 * The id of the input a field's label points at, for rows that draw their own input with an id
 * Payload wouldn't give it, as the record panel's select, person and menu rows do.
 */
export const FieldLabelFor = createContext<string | undefined>(undefined);

export const useFieldLabelFor = (): string | undefined => useContext(FieldLabelFor);
