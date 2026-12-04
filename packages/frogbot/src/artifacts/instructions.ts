import type { FrogBotRequest } from '../types/request.js';
import type { AnyArtifactKind } from './types.js';

const INTRO = [
  '## Artifacts',
  '',
  "Artifacts are things you and the person edit together in the panel beside the chat. Create one when the person asks for something they will keep, reuse or edit, such as a report, a draft or a plan, rather than for a short answer. The person may edit it while you work, so read it before you change it, and pass the revision you read to every write. An artifact is named `artifact:<id>`; `artifact_list` finds the ones in this chat. When a write returns `version_conflict`, merge your change into `latestContent` and write again with `currentRevision`; never drop the person's edit.",
  '',
  'Kinds:',
].join('\n');

/** The Artifacts section of an agent's instructions: the shared rules, then each kind's own. */
export async function artifactInstructions({
  kinds,
  req,
}: {
  kinds: readonly AnyArtifactKind[];
  req: FrogBotRequest;
}): Promise<string> {
  const lines = await Promise.all(
    kinds.map(async ({ slug, label, instructions }) => {
      const text = typeof instructions === 'function' ? await instructions({ req }) : instructions;

      return `- **${slug}** (${label}): ${text}`;
    }),
  );

  return [INTRO, ...lines].join('\n');
}
