import { describe, expect, it, vi } from 'vitest';

import { iconNames } from '../../../../packages/frogbot/src/admin/icons.js';
import { pieceInstanceDefinition } from '../../../../packages/frogbot/src/pieces/definePiece.js';
import {
  pieceCapabilities,
  type PieceInstance,
} from '../../../../packages/frogbot/src/pieces/types.js';
import { createAsana } from '../../../../packages/pieces/piece-asana/src/index.js';
import { createDropbox } from '../../../../packages/pieces/piece-dropbox/src/index.js';
import { createGithub } from '../../../../packages/pieces/piece-github/src/index.js';
import { createGitlab, defineGitlab } from '../../../../packages/pieces/piece-gitlab/src/index.js';
import { createGmail } from '../../../../packages/pieces/piece-gmail/src/index.js';
import { createGoogle } from '../../../../packages/pieces/piece-google/src/index.js';
import { createGoogleCalendar } from '../../../../packages/pieces/piece-google-calendar/src/index.js';
import { createGoogleDrive } from '../../../../packages/pieces/piece-google-drive/src/index.js';
import { createGoogleSheets } from '../../../../packages/pieces/piece-google-sheets/src/index.js';
import { createHubSpot } from '../../../../packages/pieces/piece-hubspot/src/index.js';
import { createJira } from '../../../../packages/pieces/piece-jira/src/index.js';
import { createLinear } from '../../../../packages/pieces/piece-linear/src/index.js';
import { createMicrosoftOutlook } from '../../../../packages/pieces/piece-microsoft-outlook/src/index.js';
import { createMicrosoftTeams } from '../../../../packages/pieces/piece-microsoft-teams/src/index.js';
import { createOidc } from '../../../../packages/pieces/piece-oidc/src/index.js';
import { createOkta } from '../../../../packages/pieces/piece-okta/src/index.js';
import { createSalesforce } from '../../../../packages/pieces/piece-salesforce/src/index.js';
import { createSlack } from '../../../../packages/pieces/piece-slack/src/index.js';
import { createXero } from '../../../../packages/pieces/piece-xero/src/index.js';
import { createZoom } from '../../../../packages/pieces/piece-zoom/src/index.js';

vi.mock('frogbot/pieces', () => import('../../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  '@frogbotai/piece-google',
  () => import('../../../../packages/pieces/piece-google/src/index.js'),
);

vi.mock(
  '@frogbotai/piece-microsoft',
  () => import('../../../../packages/pieces/piece-microsoft/src/index.js'),
);

vi.mock(
  '@frogbotai/piece-oidc',
  () => import('../../../../packages/pieces/piece-oidc/src/index.js'),
);

const oauth = { clientId: 'id', clientSecret: 'secret' };
const issuer = 'https://acme.okta.com';

const signInPieces: [string, PieceInstance][] = [
  ['brand-asana', createAsana({ oauth })],
  ['brand-dropbox', createDropbox({ oauth })],
  ['brand-git-hub', createGithub({ oauth })],
  ['brand-git-lab', createGitlab({ oauth })],
  ['brand-git-lab', defineGitlab({ slug: 'gitlab-internal' })({ oauth })],
  ['brand-google', createGoogle({ oauth })],
  ['brand-google', createGmail({ oauth })],
  ['brand-google', createGoogleCalendar({ oauth })],
  ['brand-google', createGoogleDrive({ oauth })],
  ['brand-google', createGoogleSheets({ oauth })],
  ['brand-hub-spot', createHubSpot({ oauth })],
  ['brand-jira', createJira({ oauth })],
  ['brand-linear', createLinear({ oauth })],
  ['brand-microsoft', createMicrosoftOutlook({ oauth })],
  ['brand-microsoft', createMicrosoftTeams({ oauth })],
  ['brand-okta', createOkta({ issuer, oauth })],
  ['brand-salesforce', createSalesforce({ oauth })],
  ['brand-slack', createSlack({ oauth })],
  ['brand-xero', createXero({ oauth })],
  ['brand-zoom', createZoom({ oauth })],
] as [string, PieceInstance][];

describe('sign-in button icons', () => {
  it.each(signInPieces.map(([icon, piece]) => [piece.slug, icon, piece] as const))(
    '%s signs in with its own brand mark, %s',
    (_, icon, piece) => {
      expect(piece[pieceCapabilities].signIn).toBe(true);
      expect(pieceInstanceDefinition(piece).icon).toBe(icon);
      expect(iconNames).toContain(icon);
    },
  );

  it('lets an Okta or OIDC method set its own icon, and leaves generic SSO without one', () => {
    expect(pieceInstanceDefinition(createOkta({ issuer, oauth, icon: 'key-round' })).icon).toBe(
      'key-round',
    );
    expect(pieceInstanceDefinition(createOidc({ issuer, oauth, icon: 'lock' })).icon).toBe('lock');
    expect(pieceInstanceDefinition(createOidc({ issuer, oauth })).icon).toBeUndefined();
  });
});
