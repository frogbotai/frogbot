import { readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { LucideIcon } from '../../../packages/ui/src/icons/types.js';

export type LoadedIcon = { name: string; Component: LucideIcon };

const iconsDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../packages/ui/src/icons',
);

const forwardRefType = Symbol.for('react.forward_ref');

const isIcon = (value: unknown): value is LucideIcon =>
  typeof value === 'object' &&
  value !== null &&
  (value as { $$typeof?: symbol }).$$typeof === forwardRefType &&
  (value as { displayName?: string }).displayName !== 'IconBase';

export const excludedIcons: Record<string, number | null> = {
  ArrowDownFilledIcon: 2,
  ArrowUpFilledIcon: 2,
  BrandAirtableIcon: 0,
  BrandAmexIcon: 0,
  BrandAsanaIcon: 0,
  BrandBraveIcon: 0,
  BrandChatGptIcon: 0,
  BrandChromeIcon: 0,
  BrandClaudeAiIcon: 0,
  BrandDiscordIcon: 0,
  BrandDiscoverIcon: 0,
  BrandDropboxIcon: 0,
  BrandFacebookIcon: 0,
  BrandFigmaIcon: 0,
  BrandFrogBotHeadIcon: 0,
  BrandFrogBotIcon: 0,
  BrandGitHubIcon: 0,
  BrandGitLabIcon: 0,
  BrandGoogleGeminiIcon: null,
  BrandGoogleIcon: 0,
  BrandHubSpotIcon: 0,
  BrandInstagramIcon: 0,
  BrandJiraIcon: 0,
  BrandLinearIcon: 0,
  BrandLinkedInIcon: 2,
  BrandMastercardIcon: 0,
  BrandMcpIcon: 4.312,
  BrandMicrosoftIcon: 0,
  BrandMondayIcon: 0,
  BrandNotionIcon: 0,
  BrandOktaIcon: 0,
  BrandPagerDutyIcon: 0,
  BrandPostHogIcon: 0,
  BrandRedditIcon: 1.5,
  BrandResendIcon: 0,
  BrandSalesforceIcon: 0,
  BrandSlackIcon: 0,
  BrandStripeIcon: 0,
  BrandTelegramIcon: 0,
  BrandTrelloIcon: 0,
  BrandTwilioIcon: 0,
  BrandVisaIcon: 0,
  BrandXeroIcon: 0,
  BrandYoutubeIcon: 0,
  BrandZendeskIcon: 0,
  BrandZoomIcon: 0,
  CheckmarkIcon: 0,
  FirmwareFavicon: 0,
  FrogBotFavicon: 0,
  LockIcon: 0,
  StopIcon: 2,
  XIcon: 0,
};

export const offCentreIcons: Record<string, { x: number; y: number }> = {
  AiUserIcon: { x: 0.1, y: 0.04 },
  ArrowDownIcon: { x: 0, y: -0.52 },
  ArrowUpIcon: { x: 0, y: 0.52 },
  CheckIcon: { x: 0, y: -0.5 },
  ChevronLeftIcon: { x: -6, y: 0 },
  ChevronRightIcon: { x: 6, y: 0 },
  ComputerIcon: { x: 0, y: 1 },
  CursorIcon: { x: 0.07, y: 0.07 },
  MagicWandIcon: { x: -1, y: -1 },
  MessageSquareTextIcon: { x: 0, y: 0.5 },
  StarIcon: { x: 0, y: -0.46 },
};

export const shapeStrokes: Record<string, number> = {
  CursorIcon: 1.5,
  InvalidStepIcon: 0.4,
};

export async function loadIcons(): Promise<LoadedIcon[]> {
  const files = readdirSync(iconsDirectory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => join(iconsDirectory, file));

  const seen = new Set<LucideIcon>();
  const loaded: LoadedIcon[] = [];

  for (const file of files) {
    const module: Record<string, unknown> = await import(pathToFileURL(file).href);

    for (const [exportName, value] of Object.entries(module)) {
      if (!isIcon(value) || seen.has(value)) continue;

      seen.add(value);

      loaded.push({
        name: exportName === 'default' ? basename(file, '.ts') : exportName,
        Component: value,
      });
    }
  }

  return loaded.sort((a, b) => a.name.localeCompare(b.name));
}
