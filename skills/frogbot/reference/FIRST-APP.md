# First App

Use this when the person asks to set up FrogBot or build their first app and the folder has no `frogbot.config.ts`. The goal: one question (plus one optional follow-up), then a running app with their data, a login and sample records, before they open a browser.

Don't run `npx skills add` first: `create-frogbot-app` installs this skill into the new app. If it already ran (some prompts start with it), don't run it again or remove that copy: create the app as below, and from step 3 on read the app's copy in `.claude/skills/frogbot/` or `.agents/skills/frogbot/`, which matches the app's FrogBot version.

## Steps

| #   | Do                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------- |
| 1   | Check `node --version` is 24.22.3 or newer. If not, give <https://nodejs.org/en/download> and wait. |
| 2   | Ask what the app is for, unless the prompt already says. Offer one optional follow-up, then build.  |
| 3   | Create the app with every flag set, so nothing prompts.                                             |
| 4   | Build the first version, with sample records.                                                       |
| 5   | Start it with `frogbot up` and make their login.                                                    |
| 6   | Show it, then offer next steps.                                                                     |

Pick every other default yourself and say what you picked in one line. Don't ask about the database, package manager, folder or AI provider.

## 1. Ask one question

Ask: "What should the app keep track of, and who uses it?" If your client has a multiple-choice question tool, use it: three example answers as options, and free text for their own. Fit the examples to anything the prompt said; otherwise:

- My customers and jobs, and who has paid
- A sales pipeline: companies, contacts and deals
- Projects and tasks for my team

When the prompt already names the app ("rebuild our HubSpot", "import my Airtable CSVs"), skip the question. Ask for the CSV files when it mentions them.

Then offer one optional follow-up, because knowing how people use the screens is what makes the first version feel built for them: "How do you picture people using it day to day? Feel free to brain dump: type or talk it through, messy is fine, the more I know the better I can shape it. Or pick one below, or skip and I'll decide." With a multiple-choice tool, give three one-click answers fitted to their app, plus **Skip, you decide**. For a lawn business, for example:

- I check today's jobs on my phone and mark them done
- My office manager chases unpaid invoices each week
- Customers book and I approve

Never ask more than this. Ask it in your own warm words, not as a form. Use the answer to pick the first screen, the default view and the one main action (see [ADMIN-DESIGN.md](ADMIN-DESIGN.md#start-from-the-person)). On skip, decide yourself and say what you assumed in one line.

## 2. Create the app

```bash
npx create-frogbot-app@latest <name> --yes --template <template> --ai <ai> --agents <agent>
cd <name>
```

| Choice       | Pick                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<name>`     | Short and from their answer, such as `lawn-jobs` or `sales`: lowercase letters, numbers and `-`. It's the folder and, later, the `https://<name>.frogbot.app` address.                                                                                                                                                                                                                                           |
| `--template` | `agency` for an agency, studio or client-services team (projects, clients, time and invoices together); `crm` for customers, contacts, deals or a sales pipeline; `asana` for projects, tasks or sprints; `gateway` for an AI gateway or private chat for a team, with API keys and budgets; `blank` for anything else. A close template beats `blank`: rename and trim its collections rather than start empty. |
| `--ai`       | The provider whose key is already in the environment: `anthropic` (`ANTHROPIC_API_KEY`), `openai` (`OPENAI_API_KEY`), `google` (`GOOGLE_GENERATIVE_AI_API_KEY`). No key: `none`. `gateway` takes only `bedrock`, `openai` or `anthropic`, and `bedrock` when there's no key. Never ask for a key to get started.                                                                                                 |
| `--agents`   | Your own client: `claude`, `codex`, `cursor`, `opencode`, `copilot` or `gemini`.                                                                                                                                                                                                                                                                                                                                 |

The app comes with this skill. Read its `SKILL.md` before you edit, and follow it from here on.

## 3. Build the first version

- Collections for the things they named, each with an `admin.icon` and `useAsTitle`. Read [COLLECTIONS.md](COLLECTIONS.md), [FIELDS.md](FIELDS.md) and [ADMIN-DESIGN.md](ADMIN-DESIGN.md).
- For each collection, the first view its work needs and at most one more: a board where records move through stages, a calendar or timeline where dates drive the work, a gallery where the picture is the point, a list otherwise. See [DESIGN-JUDGMENT.md](DESIGN-JUDGMENT.md#1-name-the-shape-of-each-collections-work).
- 5 to 10 sample records that look like their work, from a run-once script that only adds to empty collections. `agency`, `crm` and `asana` have their own: the dashboard's sample data button, or `POST /api/seed` signed in.
- Their CSV files, when they gave any.
- Then run the steps in "Before You Finish" in `SKILL.md`.

Keep the first version small. One screen they recognise beats ten they don't.

## 4. Start it and make their login

Run `frogbot up` and read the URL it prints. Then create the first login:

```sh
npx frogbot users create you@example.com --set name=You
```

It prints the database, then `Password: <password>` once. This is the person's dev login. The person doesn't need the password on this computer: the template's config already has `admin: { autoLogin: {} }`, so an app that `frogbot up` or `frogbot dev` runs signs them in as this user when they open the link. Keep the password for them to save: removing that line shows the login page, where this email and password sign in, as they do anywhere else.

- Use the person's email if you know it, else `you@example.com`. Pass each required field of the auth collection with `--set <field>=<value>`; the templates' users need a `name`. If it names a missing field, add it and run again.
- Never write a password yourself, in a script, a seed or a config. The command makes a new random one for each app, so no two FrogBot apps share a login someone could guess.
- It works only while the collection has no users, and only on a local SQLite file unless you pass `--yes`. Don't pass `--yes` without asking the person: it writes to whatever database `DATABASE_URL` points at.
- The login lives in the local database. `frogbot deploy` sends it only with `--data`, and the skill's deploy rules make that the person's choice. On Dojo they sign in with **Continue with Dojo**, so a first deploy doesn't need `--data` for their login.

## 5. Show it

Send one short message:

- The link. Say it opens signed in, and give the email and password to save for later.
- What you built, in one line per screen.
- Three things to try, such as "drag a job to Paid".
- What you picked for them in step 2, in one line.

Then offer the next steps, one line each, and do none until they choose:

| Next step           | How                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------ |
| Put it online       | `npx frogbot deploy`; see "Sharing The App" in `SKILL.md`. Sign-in is a link they approve. |
| Add an AI assistant | Needs a provider key in `.env`; see [AGENTS.md](AGENTS.md).                                |
| Automate a step     | "Remind me when a job is unpaid for a week"; see [AUTOMATIONS.md](AUTOMATIONS.md).         |
