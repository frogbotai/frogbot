import type { Noun } from '../command.js';
import type { DojoClient } from '../dojo.js';
import { dojoList } from '../dojo.js';
import { done } from '../io.js';
import { byIdOrName, relationId } from './resolve.js';

/** A template as Dojo's Templates page reads it: FrogBot's own, and ones saved in your workspaces. */
export type Template = {
  id: string | number;
  name: string;
  summary: string;
  tags?: string[] | null;
  workspace?: string | number | { id: string | number } | null;
};

async function listTemplates(dojo: DojoClient): Promise<Template[]> {
  return dojoList<Template>(dojo, '/api/templates?depth=0&limit=100&sort=name', {
    what: "Couldn't list the templates",
  });
}

/** The template `ref` names by id, or by its name in any case. Refuses a name two templates share. */
export async function findTemplate(dojo: DojoClient, ref: string): Promise<Template> {
  return byIdOrName(await listTemplates(dojo), ref, {
    many: 'templates',
    none: `No template "${ref}". templates list shows them.`,
  });
}

/** `templates list`. `apps create --template` makes an app from one. */
export const templates: Noun = {
  summary: 'List the templates a new app can start from.',
  verbs: {
    list: {
      summary: "List FrogBot's templates and the ones saved in your workspaces.",
      run: async ({ io, dojo }) => {
        const listed = (await listTemplates(dojo())).map(
          ({ id, name, summary, tags, workspace }) => ({
            id,
            name,
            summary,
            tags: tags ?? [],
            workspace: relationId(workspace) ?? null,
          }),
        );

        done(
          io,
          listed,
          listed.length
            ? listed.map(({ id, name, summary }) => `${id}  ${name}  ${summary}`)
            : ['[frogbot] No templates yet.'],
        );
      },
    },
  },
};
