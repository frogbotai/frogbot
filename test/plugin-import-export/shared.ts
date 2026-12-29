import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { testPort } from '../__helpers/shared/testPorts.js';

export const usersSlug = 'users';
export const companiesSlug = 'companies';
export const tagsSlug = 'tags';
export const contactsSlug = 'contacts';
export const notesSlug = 'notes';
export const importsSlug = 'imports';

export const importsDir = path.join(tmpdir(), 'frogbot-plugin-import-export', randomUUID());

export const exportsDir = path.join(importsDir, 'exports');

/** A file of the app's own, which an exports hook uploads. */
export const appFile = path.join(importsDir, 'app', 'keep-me.txt');

/** Export names that make the exports collection's hooks misbehave. */
export const exportNames = {
  nestedUpload: 'nested-upload',
  nestedUploadThenThrow: 'nested-upload-then-throw',
  throwBeforeChange: 'throw-before-change',
  invalid: 'invalid',
};

/** What `req.file` held each time an exports `beforeChange` hook ran. */
export const exportHookFiles: { data: string; size: number; text: string }[] = [];

export const mediaSlug = 'media';

/** The stub model server the AI suggestion suite answers from. */
export const modelPort = testPort(3994);

export const suggestModel = 'test/mapper';

/** Companies with this name are hidden from reads without `overrideAccess`. */
export const hiddenCompanyName = 'Hidden Co';

/** Companies with this name fail validation, so creating one fails. */
export const brokenCompanyName = 'Broken Co';

export const brokenCompanyMessage = 'Broken company names are not allowed';

/** The rows the app's `hooks.before` on `notes` received, one entry per batch. */
export const notesHookCalls: Record<string, unknown>[][] = [];

/** What the import collection override's `read` access got as `req.frogbot`, one entry per call. */
export const importReadFrogBots: unknown[] = [];
