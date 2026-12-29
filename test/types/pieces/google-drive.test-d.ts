import { createGoogleDrive, type DriveFile } from '@frogbotai/piece-google-drive';
import type { SavedPieceFile } from 'frogbot/pieces';
import { expectTypeOf } from 'vitest';

const drive = createGoogleDrive({ auth: { accessToken: 'token' } });

const _listed = drive.listFiles({ input: { folderId: 'folder', depth: 2, downloadFiles: true } });

expectTypeOf<Parameters<typeof drive.listFiles>[0]['input']>().toEqualTypeOf<{
  folderId: string;
  depth?: number | undefined;
  includeTrashed?: boolean | undefined;
  downloadFiles?: boolean | undefined;
  includeSharedDrives?: boolean | undefined;
}>();

expectTypeOf<Awaited<typeof _listed>['files']>().toEqualTypeOf<DriveFile[]>();

expectTypeOf<Awaited<typeof _listed>['downloadedFiles']>().toEqualTypeOf<
  SavedPieceFile[] | undefined
>();

expectTypeOf<Awaited<typeof _listed>['incompleteSearch']>().toEqualTypeOf<boolean>();

const _listFilesRejectsSearchFilesInput = () =>
  // @ts-expect-error listFiles does not accept searchFiles input
  drive.listFiles({ input: { query: 'report' } });

const app = { clientId: 'client', clientSecret: 'secret' };

createGoogleDrive({ oauth: app, scopes: ({ defaultScopes }) => [...defaultScopes, 'drive.file'] });

// @ts-expect-error drive.files is not a Google Drive scope name
createGoogleDrive({ oauth: app, scopes: ['drive.files'] });
