import type { DocID } from '../collections/config/types.js';
import type { Endpoint } from '../endpoints/types.js';
import { frogbotError } from '../errors/catalog.js';
import type { FrogBotRequest } from '../types/request.js';
import {
  ARTIFACT_AGENT_CONTEXT_KEY,
  artifactEditContext,
  CHAT_ARTIFACTS_SLUG,
  suggestionsOf,
} from './collection.js';
import { applySuggestion, type TextChange } from './suggestions.js';
import type { ArtifactDocument } from './types.js';

/** What a person does with a suggestion: apply it to the content, or drop it. */
export type ArtifactReviewAction = 'accept' | 'reject';

/**
 * Accepts or rejects one suggestion as the request's person, and returns the saved artifact.
 * Accepting applies it to `content`; rejecting drops it. Either bumps `revision` through the
 * revision claim, so an open panel refreshes through its conflict path. A suggestion whose text
 * is gone can only be rejected. The agent's request context is refused: only a person reviews.
 */
export async function reviewArtifactSuggestion({
  req,
  id,
  suggestionId,
  action,
}: {
  req: FrogBotRequest;
  id: DocID;
  suggestionId: string;
  action: ArtifactReviewAction;
}): Promise<ArtifactDocument> {
  if (req.context[ARTIFACT_AGENT_CONTEXT_KEY] !== undefined) {
    throw frogbotError('artifact.person-only');
  }

  const doc = (await req.frogbot
    .findByID({ collection: CHAT_ARTIFACTS_SLUG, id, depth: 0, req, overrideAccess: false })
    .catch(() => undefined)) as ArtifactDocument | undefined;

  if (!doc) throw frogbotError('artifact.not-found');

  const suggestions = suggestionsOf(doc);
  const suggestion = suggestions.find((candidate) => candidate.id === suggestionId);

  if (!suggestion) throw frogbotError('artifact.suggestion-not-found');

  const rest = suggestions.filter((candidate) => candidate !== suggestion);
  let content = doc.content;
  let changes: TextChange[] | undefined;

  if (action === 'accept') {
    const applied =
      typeof doc.content === 'string' ? applySuggestion(doc.content, suggestion) : undefined;

    if (!applied || 'orphaned' in applied) {
      throw frogbotError('artifact.suggestion-orphaned', applied?.orphaned);
    }

    content = applied.content;
    changes = [applied.change];
  }

  return (await req.frogbot.update({
    collection: CHAT_ARTIFACTS_SLUG,
    id: doc.id,
    context: artifactEditContext(doc.id, doc.revision, content, changes),
    data: { content, suggestions: rest, revision: doc.revision },
    depth: 0,
    req,
    overrideAccess: false,
  })) as ArtifactDocument;
}

/**
 * `POST /api/frogbot-chat-artifacts/:id/suggestions/:suggestion/:action`, where `action` is
 * `accept` or `reject`: the panel's thin wrapper around `reviewArtifactSuggestion`.
 */
export const reviewSuggestionEndpoint: Endpoint = {
  path: '/:id/suggestions/:suggestion/:action',
  method: 'post',
  handler: async (req: FrogBotRequest) => {
    const { id, suggestion, action } = req.routeParams ?? {};

    if (
      typeof id !== 'string' ||
      typeof suggestion !== 'string' ||
      (action !== 'accept' && action !== 'reject')
    ) {
      throw frogbotError('artifact.suggestion-not-found');
    }

    const doc = await reviewArtifactSuggestion({ req, id, suggestionId: suggestion, action });

    return Response.json(doc);
  },
};
