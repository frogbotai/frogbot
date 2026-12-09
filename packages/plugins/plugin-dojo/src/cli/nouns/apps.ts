import { nameTaken, toSlug } from '../appSlug.js';
import type { Noun } from '../command.js';
import { dojoJSON, dojoList, segment } from '../dojo.js';
import { dojoError, dojoStop, ShareError } from '../error.js';
import { dojoProgram, done } from '../io.js';
import { whenPaid } from '../payment.js';
import { findWorkspace } from '../workspaces.js';
import { appActions } from './appActions.js';
import { intoFlag, recipient, sendHandover, toFlag, withPayLink } from './handovers.js';
import { resolveProject } from './projects.js';
import { appAddress, count, findApp, relationId, whereEquals } from './resolve.js';
import { findTemplate } from './templates.js';

type App = {
  id: string | number;
  name: string;
  slug: string;
  workspace: string | number | { id: string | number };
  domain?: string | null;
  startedAt?: string | null;
  runtime?: { machine?: string | null } | null;
};

const ownerNeeded = 'owner access to the app';
const adminNeeded = 'Admin access to the app';

const shown = ({ id, name, slug, workspace, domain, startedAt, runtime }: App) => ({
  id,
  name,
  slug,
  workspace: typeof workspace === 'object' ? workspace.id : workspace,
  url: appAddress(slug),
  domain: domain ?? null,
  started: Boolean(startedAt || runtime?.machine),
});

/**
 * `apps`: pull and logs, list, get, create, rename, delete, move and handover, then run, keep, Trash and data.
 * `frogbot deploy` ships an app.
 */
export const apps: Noun = {
  summary: 'Pull, read logs of, run and manage your apps.',
  verbs: {
    pull: {
      summary: "Download an app's live source into a new folder.",
      args: '<app>',
      flags: {
        data: {
          type: 'boolean',
          help: "Owners only: bring the live database, files and the app's secret too.",
        },
      },
      raw: async (args, io) => (await import('../pull.js')).runPull(args, io),
    },
    logs: {
      summary: "Print an app's runtime logs.",
      args: '[app]',
      flags: { follow: { type: 'boolean', help: 'Keep printing new lines. Not with --json.' } },
      raw: async (args, io) => (await import('../logs.js')).runLogs(args, io),
    },
    list: {
      summary: 'List the apps you can see.',
      flags: { workspace: { type: 'string', value: 'slug', help: 'Only apps in this workspace.' } },
      run: async ({ io, dojo, values }) => {
        const slug = typeof values.workspace === 'string' ? values.workspace : undefined;
        const workspace = slug ? await findWorkspace({ dojo: dojo(), io, slug }) : undefined;
        const filter = workspace ? `&${whereEquals('workspace', workspace.id)}` : '';

        const docs = await dojoList<App>(dojo(), `/api/apps?depth=0&limit=100&sort=name${filter}`, {
          what: "Couldn't list your apps",
        });

        const listed = docs.map(shown);

        done(
          io,
          listed,
          listed.map(({ slug: app, url }) => `${app}  ${url}`),
        );
      },
    },
    get: {
      summary: "Show an app's address, whether it has started, and your access.",
      args: '[app]',
      run: async ({ io, dojo, positionals: [ref = ''] }) => {
        const app = await findApp(dojo(), ref);
        const shownApp = { ...app, url: appAddress(app.slug) };

        done(io, shownApp, [
          `${app.slug}  ${shownApp.url}`,
          `Started: ${app.started ? 'yes' : 'not yet'}`,
          ...(app.level ? [`Your access: ${app.level}`] : []),
        ]);
      },
    },
    create: {
      summary: 'Create an empty app to deploy to later, or one built from a template.',
      args: '<name>',
      flags: {
        workspace: { type: 'string', value: 'slug', help: 'Needed when you are in more than one.' },
        template: {
          type: 'string',
          value: 'template',
          help: 'Build it from this template, by id or name. templates list shows them.',
        },
      },
      run: async ({ io, dojo, positionals: [name = ''], values }) => {
        const appSlug = toSlug(name);
        const slug = typeof values.workspace === 'string' ? values.workspace : undefined;
        const template =
          typeof values.template === 'string'
            ? await findTemplate(dojo(), values.template)
            : undefined;

        const home = relationId(template?.workspace);
        const workspace = await findWorkspace({
          dojo: dojo(),
          io,
          slug,
          ...(template &&
            home !== undefined && {
              home: {
                id: home,
                refuse: (saved) =>
                  `${template.name} is saved in ${saved}; create the app there with --workspace ${saved}.`,
              },
            }),
        });

        const created = await whenPaid(dojo(), io, () =>
          dojo().request(
            template ? `/api/templates/${segment(template.id)}/use` : '/api/apps?depth=0',
            () => ({
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ name, slug: appSlug, workspace: workspace.id }),
            }),
          ),
        );

        if (!created.ok) {
          const stop = await dojoStop(created.clone(), "Dojo couldn't create the app");

          if (
            created.status === 409 ||
            nameTaken(created.status, (await dojoError(created)).body)
          ) {
            throw new ShareError(`The name "${appSlug}" is taken on Dojo. Choose another.`, 1, {
              code: 'name_taken',
              status: created.status,
            });
          }

          throw stop;
        }

        if (template) {
          const { app, deploymentId } = (await created.json()) as {
            app: { id: string | number; slug: string; name: string };
            deploymentId: string | number;
          };

          done(io, { ...app, url: appAddress(app.slug), template: template.id, deploymentId }, [
            `[frogbot] Created ${app.slug} in ${workspace.name} from ${template.name}. Its first build is ${deploymentId}:`,
            `${dojoProgram(io.program)} deployments logs ${deploymentId} --follow`,
          ]);

          return;
        }

        const { doc } = (await created.json()) as { doc: App };

        done(io, shown(doc), [`[frogbot] Created ${doc.slug} in ${workspace.name}.`]);
      },
    },
    rename: {
      summary: 'Rename an app. Its slug and address stay.',
      args: '[app] <name>',
      run: async ({ io, dojo, positionals: [ref = '', name = ''] }) => {
        const app = await findApp(dojo(), ref);

        const { doc } = await dojoJSON<{ doc: App }>(
          dojo(),
          `/api/apps/${segment(app.id)}?depth=0`,
          {
            method: 'PATCH',
            body: { name },
            what: "Dojo couldn't rename the app",
            needs: ownerNeeded,
          },
        );

        done(io, shown(doc), [`[frogbot] Renamed ${doc.slug} to ${doc.name}.`]);
      },
    },
    delete: {
      summary: 'Move an app to Trash. Dojo deletes it for good after 30 days.',
      args: '[app]',
      confirm: true,
      run: async ({ io, dojo, confirm, positionals: [ref = ''] }) => {
        const app = await findApp(dojo(), ref);

        await confirm(
          `Move ${app.slug} to Trash? It stops now and is deleted for good in 30 days unless restored.`,
        );

        const { purgeAt } = await dojoJSON<{ deletedAt: string; purgeAt: string }>(
          dojo(),
          `/api/apps/${segment(app.id)}/trash`,
          { method: 'POST', what: "Dojo couldn't delete the app", needs: ownerNeeded },
        );

        done(io, { deleted: { id: app.id, slug: app.slug }, purgeAt }, [
          `[frogbot] Moved ${app.slug} to Trash. It's deleted for good ${purgeAt}; ${dojoProgram(io.program)} apps restore ${app.slug} brings it back.`,
        ]);
      },
    },
    move: {
      summary:
        'Move an app to another workspace you admin, at once, or into another project of its workspace.',
      args: '[app]',
      flags: {
        workspace: {
          ...intoFlag,
          help: `${intoFlag.help} That workspace pays for it from then on.`,
        },
        project: {
          type: 'string',
          value: 'project',
          help: "The project it moves into, by id or name, in the app's workspace.",
        },
      },
      confirm: true,
      run: async ({ io, dojo, confirm, values, positionals: [ref = ''] }) => {
        const slug = typeof values.workspace === 'string' ? values.workspace.trim() : '';
        const named = typeof values.project === 'string' ? values.project.trim() : '';

        if (Boolean(slug) === Boolean(named)) {
          throw new ShareError('Pass --workspace <slug> or --project <project>, one of them.', 2);
        }

        const app = await findApp(dojo(), ref);

        if (named) {
          const project = await resolveProject({
            dojo: dojo(),
            ref: named,
            ...(app.workspace !== undefined && {
              workspace: { id: app.workspace, label: `${app.slug}'s workspace` },
            }),
          });

          await confirm(
            `Move ${app.slug} into the project ${project.name}? The project's people get access to it.`,
          );

          await dojoJSON<{ doc: App }>(dojo(), `/api/apps/${segment(app.id)}?depth=0`, {
            method: 'PATCH',
            body: { project: project.id },
            what: `Dojo couldn't move ${app.slug} into ${project.name}`,
            needs: adminNeeded,
          });

          done(io, { app: app.slug, project: { id: project.id, name: project.name } }, [
            `[frogbot] Moved ${app.slug} into the project ${project.name}.`,
          ]);

          return;
        }

        const workspace = await findWorkspace({ dojo: dojo(), io, slug });

        await confirm(
          `Move ${app.slug} to ${workspace.name} (${workspace.slug}) now? It keeps running at its address; ${workspace.name} pays for it from then on.`,
        );

        const { moved } = await withPayLink(dojo(), io, () =>
          dojoJSON<{ moved: (string | number)[] }>(dojo(), `/api/apps/${segment(app.id)}/move`, {
            method: 'POST',
            body: { workspace: workspace.id },
            what: `Dojo couldn't move ${app.slug}`,
            needs: `${adminNeeded}, and Admin access to ${workspace.slug}`,
          }),
        );

        done(io, { app: app.slug, workspace: workspace.slug, moved }, [
          `[frogbot] Moved ${app.slug} to ${workspace.slug}${moved.length > 1 ? ` with ${count(moved.length - 1, 'other app')}` : ''}.`,
        ]);
      },
    },
    handover: {
      summary:
        'Hand an app to someone. Dojo emails them a link to accept it into a workspace they admin; it waits 7 days.',
      args: '[app]',
      flags: { to: toFlag },
      confirm: true,
      run: async ({ io, dojo, confirm, values, positionals: [ref = ''] }) => {
        const email = recipient(values.to);
        const app = await findApp(dojo(), ref);

        await confirm(
          `Hand ${app.slug} to ${email}? Once they accept, their workspace pays for it; everyone keeps access, Admins from outside it as Editors.`,
        );

        await sendHandover({
          io,
          dojo: dojo(),
          path: `/api/apps/${segment(app.id)}/handover`,
          name: app.slug,
          email,
          needs: adminNeeded,
        });
      },
    },
    ...appActions,
  },
};
