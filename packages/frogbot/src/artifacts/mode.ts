import type { UIMessage } from 'ai';

import type { DocID } from '../collections/config/types.js';
import type { FrogBotRequest } from '../types/request.js';
import { isRecord } from '../utilities/isRecord.js';
import { artifactIdOf } from './pointer.js';
import type { AnyArtifactKind, ArtifactEdits, ArtifactMode } from './types.js';

/** Where a run keeps the mode each artifact had in the panel when the person sent the message. */
export const ARTIFACT_MODES_CONTEXT_KEY = 'frogbotArtifactModes';

/** The Payload preference a person's mode for one artifact is saved under. */
export function artifactModePreferenceKey(id: DocID): string {
  return `artifact-mode-${String(id)}`;
}

function sentModes(messages: readonly UIMessage[]): Record<string, string> {
  const modes: Record<string, string> = {};

  for (const message of messages) {
    for (const part of message.parts ?? []) {
      if (part.type !== 'data-panel-context' || !isRecord(part.data)) continue;

      const { kind, id, mode } = part.data;

      if (kind !== 'artifact' || typeof mode !== 'string' || typeof id !== 'string') continue;

      try {
        modes[String(artifactIdOf(id))] = mode;
      } catch {
        continue;
      }
    }
  }

  return modes;
}

/**
 * Records the mode each artifact's panel showed on the run's newest user message, and on messages
 * steered into the run after it, so the artifact tools follow what the person sees. A later message
 * wins.
 */
export function recordArtifactModes(req: FrogBotRequest, messages: readonly UIMessage[]): void {
  const modes = sentModes(messages);

  if (Object.keys(modes).length === 0) return;

  req.context[ARTIFACT_MODES_CONTEXT_KEY] = {
    ...(req.context[ARTIFACT_MODES_CONTEXT_KEY] as Record<string, string> | undefined),
    ...modes,
  };
}

/** The newest user message, the one a run answers. */
export function newestUserMessage(messages: readonly UIMessage[]): UIMessage[] {
  const newest = [...messages].reverse().find((message) => message.role === 'user');

  return newest ? [newest] : [];
}

async function savedMode(req: FrogBotRequest, id: DocID): Promise<string | undefined> {
  if (!req.user) return undefined;

  const { docs } = await req.frogbot.find({
    collection: 'payload-preferences',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req,
    where: {
      and: [
        { key: { equals: artifactModePreferenceKey(id) } },
        { 'user.relationTo': { equals: req.user.collection } },
        { 'user.value': { equals: req.user.id } },
      ],
    },
  });

  const value = (docs[0] as { value?: unknown } | undefined)?.value;

  return typeof value === 'string' ? value : undefined;
}

/**
 * The mode an artifact is in for the person the run answers: the one their panel sent with the
 * message, else the one they saved, else the kind's first. A slug the kind doesn't list counts as
 * the first. `undefined` when the kind has no modes.
 */
export async function resolveArtifactMode({
  req,
  kind,
  id,
}: {
  req: FrogBotRequest;
  kind: AnyArtifactKind;
  id: DocID;
}): Promise<ArtifactMode | undefined> {
  const [first] = kind.modes ?? [];

  if (!first) return undefined;

  const sent = (req.context[ARTIFACT_MODES_CONTEXT_KEY] as Record<string, string> | undefined)?.[
    String(id)
  ];

  const slug = sent ?? (await savedMode(req, id));

  return kind.modes?.find((mode) => mode.slug === slug) ?? first;
}

/** What an edit does in a mode. No mode edits directly. */
export function editsOf(mode: ArtifactMode | undefined): ArtifactEdits {
  return mode?.edits ?? 'direct';
}

const EDITS_TEXT: Record<ArtifactEdits, string> = {
  direct: 'Your writes change the content directly.',
  suggest:
    'Your writes become suggestions the person accepts or rejects; the content stays as it is until then.',
  none: "The person can't edit; your writes still change the content directly.",
};

/** What the agent's writes do in a mode, in words for the model. */
export function editsText(mode: ArtifactMode | undefined): string {
  return EDITS_TEXT[editsOf(mode)];
}
