# Design cases

Past design decisions, each with what was proposed, why the owner turned it down, what was chosen and the lesson. Read them before you design anything a developer will write or a person will see, and decide the next question the way these were decided. The rules in [API shape](../../CONTRIBUTING.md#api-shape) are the short form; the cases are the reasoning.

Only decisions the owner made in his own words go here. A recommended option that nobody answered, or a choice an agent made on its own, is not a case and is never added.

To add a case, copy the template at the end. Write what was proposed fairly: a later reader has to see why it looked reasonable.

| Case                                                           | Problem                                              | Lesson, short                                                                                                              |
| -------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| [1](#1-two-places-asked-a-person-to-approve-a-tool-call)       | Two places asked a person to approve a tool call     | Before adding an option, find the one that already does that job.                                                          |
| [2](#2-a-separate-hook-to-rewrite-a-tools-input)               | A separate hook to rewrite a tool's input            | A hook gets a value and returns the value, as the precedent's hooks do.                                                    |
| [3](#3-hooks-at-the-root-of-the-config)                        | Hooks at the root of the config                      | Put a new option at the level where the precedent puts the same kind of thing, even when a higher level would save a line. |
| [4](#4-a-turn-that-looked-like-several-turns)                  | A turn that looked like several turns                | Define a lifecycle event by what is saved, not by how many requests carried it.                                            |
| [5](#5-approval-and-mode-controls-in-the-chat-composer)        | Approval and mode controls in the chat composer      | Put a control where the person meets the question, not where there is room.                                                |
| [6](#6-a-new-field-type-for-each-field-kind)                   | A new field type for each field kind                 | Extend with the precedent's own building block before inventing a new one.                                                 |
| [7](#7-wrapping-or-keeping-what-payload-already-does)          | Wrapping or keeping what Payload already does        | When the precedent has the feature, use it as is, and delete ours when the precedent catches up.                           |
| [8](#8-what-an-empty-value-shows)                              | What an empty value shows                            | Empty is not zero, and an empty cell shows nothing.                                                                        |
| [9](#9-an-agent-to-fill-one-field)                             | An agent to fill one field                           | Keep a feature as simple as its job.                                                                                       |
| [10](#10-supporting-every-payload-surface)                     | Supporting every Payload surface                     | Following the precedent's design is not the same as exposing all of it.                                                    |
| [11](#11-a-default-ai-provider)                                | A default AI provider                                | Turning a feature on by default (case 23) is different from choosing a vendor or a cost for someone.                       |
| [12](#12-tying-the-sdk-to-nextjs)                              | Tying the SDK to Next.js                             | Don't couple a public piece to one framework because it is the one in use today.                                           |
| [13](#13-a-one-off-component-for-one-screen)                   | A one-off component for one screen                   | Use and improve the shared component.                                                                                      |
| [14](#14-frogbots-styles-beating-the-apps)                     | FrogBot's styles beating the app's                   | The developer's code wins over FrogBot's defaults.                                                                         |
| [15](#15-access-rules-that-core-ships)                         | Access rules that core ships                         | Access is the app's.                                                                                                       |
| [16](#16-guardrails-for-one-kind-of-app-in-core)               | Guardrails for one kind of app in core               | Opinionated rules for one kind of app go in that app's template.                                                           |
| [17](#17-comments-and-activity-in-one-feed)                    | Comments and activity in one feed                    | Ship building blocks a developer composes, not a bundle.                                                                   |
| [18](#18-a-plain-text-comment-box)                             | A plain text comment box                             | Build on the precedent's strongest feature instead of a lesser version of it.                                              |
| [19](#19-a-new-plugin-for-something-that-already-exists)       | A new plugin for something that already exists       | A plugin has to earn its place.                                                                                            |
| [20](#20-api-key-limits-inside-the-api-keys-plugin)            | API key limits inside the API keys plugin            | Split two features when one is useful without the other.                                                                   |
| [21](#21-the-first-run-of-a-polling-trigger)                   | The first run of a polling trigger                   | Do what the person starting the feature would expect, even when some existing integrations behave otherwise.               |
| [22](#22-guarding-the-developer-against-their-own-app)         | Guarding the developer against their own app         | Trust the developer with their own app and spend guardrails on end users and agents.                                       |
| [23](#23-a-feature-that-ships-off)                             | A feature that ships off                             | Default on, with one boolean to turn it off.                                                                               |
| [24](#24-what-a-sign-in-or-an-agent-may-change)                | What a sign-in or an agent may change                | A credential acts as the person and can only narrow from there.                                                            |
| [25](#25-a-second-deploy-command)                              | A second deploy command                              | One command per job, and product-specific verbs under their product's name.                                                |
| [26](#26-keeping-the-old-shape-for-compatibility)              | Keeping the old shape for compatibility              | With zero users, choose the best design every time.                                                                        |
| [27](#27-tools-a-plugin-adds-without-being-asked)              | Tools a plugin adds without being asked              | Composability over configurability: ship a piece the developer imports and places.                                         |
| [28](#28-false-to-remove-a-slot)                               | False to remove a slot                               | Don't add a special value for what the normal value already says.                                                          |
| [29](#29-a-slot-placed-after-an-optional-element)              | A slot placed after an optional element              | Replace a leaf, add items to a container, and never anchor a slot to something that may be absent.                         |
| [30](#30-a-template-string-with-placeholders)                  | A template string with placeholders                  | When a value sometimes needs logic, take a string or a function, as the precedent's labels do.                             |
| [31](#31-a-config-flag-for-a-different-look)                   | A config flag for a different look                   | A different look is a component override, not a new config option.                                                         |
| [32](#32-where-a-per-person-setting-lives)                     | Where a per-person setting lives                     | The default sits on the thing it describes, and a person's choice follows the person.                                      |
| [33](#33-limits-and-guards-nobody-asked-for)                   | Limits and guards nobody asked for                   | Don't add a cap, timeout or guard that no app asked for and the precedent doesn't have.                                    |
| [34](#34-a-new-api-for-events)                                 | A new API for events                                 | Before a new primitive, look for the lowest existing one that does the job.                                                |
| [35](#35-automatic-behavior-reaching-the-apps-own-jobs)        | Automatic behavior reaching the app's own jobs       | Automatic behavior stops at FrogBot's own things.                                                                          |
| [36](#36-payload-showing-through-in-app-code)                  | Payload showing through in app code                  | Payload is the engine and the precedent, not the surface a developer writes against.                                       |
| [37](#37-an-inherited-option-nobody-should-use)                | An inherited option nobody should use                | An option FrogBot doesn't use is removed from the types and docs, and fails loudly if set.                                 |
| [38](#38-payloads-token-names-as-the-theme-api)                | Payload's token names as the theme API               | Names a developer writes are FrogBot's own; the newer ruling replaced "reuse Payload's tokens".                            |
| [39](#39-a-setting-for-the-default-view)                       | A setting for the default view                       | Let order or presence carry the meaning before adding an option.                                                           |
| [40](#40-marking-a-record-done-by-matching-a-value)            | Marking a record done by matching a value            | Name the primitive, and model the option on the precedent's (`useAsTitle`).                                                |
| [41](#41-a-new-name-where-the-precedent-has-one)               | A new name where the precedent has one               | Before naming a key, look for the precedent's name for it, and reopen a ruling when a clearer name turns up.               |
| [42](#42-a-view-switcher-that-only-changes-the-layout)         | A view switcher that only changes the layout         | A view is a named, saved setup in plain data, not a layout mode.                                                           |
| [43](#43-the-same-thing-shown-twice)                           | The same thing shown twice                           | Show a thing once, and delete the repeat instead of moving it.                                                             |
| [44](#44-a-screen-designed-from-the-data)                      | A screen designed from the data                      | Start from who opens the screen and what they do there.                                                                    |
| [45](#45-a-number-or-rule-nobody-checked)                      | A number or rule nobody checked                      | Check the product people already use, or the saved research, before asserting or asking.                                   |
| [46](#46-the-skill-questioning-the-person)                     | The skill questioning the person                     | An agent answers what it can and asks at most one optional, easy question.                                                 |
| [47](#47-temporary-code-to-remove-later)                       | Temporary code to remove later                       | Leave a gap rather than write code someone has to remember to remove.                                                      |
| [48](#48-an-error-that-stops-at-the-error)                     | An error that stops at the error                     | Every error points to the docs page and heading that fixes it, and a check keeps the links alive.                          |
| [49](#49-asking-for-a-ruling-on-a-summary)                     | Asking for a ruling on a summary                     | Show the exact thing a developer will write, complete, before asking for a ruling or a merge.                              |
| [50](#50-thirty-new-options-for-one-feature)                   | Thirty new options for one feature                   | Ask of each option: is it covered, would a real app change it, or does it only need a good default?                        |
| [51](#51-server-wiring-in-the-developers-code)                 | Server wiring in the developer's code                | Write the config, run one command. Every extra step needs a reason.                                                        |
| [52](#52-ai-calls-on-a-side-namespace-with-string-model-names) | AI calls on a side namespace with string model names | Operations sit on the main object, and anything a developer types gets autocomplete.                                       |
| [53](#53-tools-defined-with-another-librarys-helper)           | Tools defined with another library's helper          | A FrogBot thing is a typed plain object; the developer never imports the library underneath.                               |
| [54](#54-a-shared-runner-for-hook-calls)                       | A shared runner for hook calls                       | Readable beats DRY in core's own code: write each operation out, as the precedent does.                                    |
| [55](#55-many-hooks-with-mixed-names)                          | Many hooks with mixed names                          | A hook needs a real use case, and its name says when it runs: before or after.                                             |
| [56](#56-logic-written-inside-an-endpoint)                     | Logic written inside an endpoint                     | Logic lives in a service, and an endpoint is a thin wrapper around it.                                                     |
| [57](#57-a-frogbot-prefix-on-every-name)                       | A FrogBot prefix on every name                       | Name things as the precedent names them, with no brand prefix.                                                             |
| [58](#58-a-new-feature-bent-to-fit-the-precedents-options)     | A new feature bent to fit the precedent's options    | Match the precedent where it has the feature; design a new one from the FrogBot user first.                                |
| [59](#59-fixing-an-edge-case-nobody-has-hit)                   | Fixing an edge case nobody has hit                   | A rare edge case gets a line in the docs, and a fix when a real user hits it.                                              |
| [60](#60-a-separate-registry-for-tool-ui)                      | A separate registry for tool UI                      | What belongs to a thing is set on that thing, and component paths go through the import map.                               |
| [61](#61-two-things-to-set-up-for-one-outside-service)         | Two things to set up for one outside service         | One outside service is one thing to configure, once, in code.                                                              |
| [62](#62-patching-a-dependency)                                | Patching a dependency                                | Never patch a dependency: change our side and report the bug upstream.                                                     |
| [63](#63-a-separate-setup-for-each-surface)                    | A separate setup for each surface                    | One config and one UI package serve every surface.                                                                         |

## 1. Two places asked a person to approve a tool call

- **Situation.** Agents needed app-wide rules for tool calls: log them, block some, ask a person before risky ones.
- **Proposed.** A `beforeToolCall` hook that returns `allow`, `ask` or `deny`. A tool already had `approval`, so a call could be sent to a person by the tool, by a hook, or by both, and core merged the answers (deny beats ask, ask beats allow).
- **Why not.** It is the same job in two places. A developer reading a tool can no longer tell whether its calls will ask. The merge rules were the most complicated code in the change, and the hook's return type had to carry a decision, a reason and a grant key.
- **Chosen.** Asking a person lives only on the tool: `access` says whether an agent or user may have the tool, `approval` says whether a person confirms a call. Hooks never ask.
- **Lesson.** Before adding an option, find the one that already does that job. If it exists, the new one is a duplicate, however convenient. A return type that looks crowded usually means two jobs.

## 2. A separate hook to rewrite a tool's input

- **Situation.** Apps want to change a tool's input before it runs, for example to trim what a browser tool receives.
- **Proposed.** A fifth hook, `transformToolInput`, beside `beforeToolCall`. It ran when the model's call was parsed and again after an approval, so it had to be pure and repeatable, and core checked that both runs matched.
- **Why not.** A developer expects "before the tool call" to be where the input can change, as `beforeChange` is where data changes. Two hooks that both run before a call is one too many, and the second run added rules and a bug where a chat could get stuck.
- **Chosen.** `beforeToolCall` gets the input and returns a new input, or nothing to keep it. It throws to block the call. It runs once, and the result is saved with the waiting call.
- **Lesson.** A hook gets a value and returns the value, as the precedent's hooks do. It returns, it doesn't mutate. Name a hook for when it runs and let it do the one thing people expect there.

## 3. Hooks at the root of the config

- **Situation.** The tool and turn hooks needed a home in the config.
- **Proposed.** The root `hooks` of the config, so one line covers every agent, plus `hooks` on each agent.
- **Why not.** The root `hooks` held only `afterError`. Hooks belong to the thing they act on: collection hooks on the collection, field hooks on the field. An agent is like a collection and a tool is like a field, so a developer looks for agent hooks on the agent.
- **Chosen.** The hooks live on the agent only. A plugin that wants a hook on every agent maps over the agents, the way plugins map over collections. Tools get no hooks of their own: a tool has `execute`.
- **Lesson.** Put a new option at the level where the precedent puts the same kind of thing, even when a higher level would save a line. Nothing new goes at the root.

## 4. A turn that looked like several turns

- **Situation.** `beforeTurn` and `afterTurn` run around a chat reply. A reply can pause for an approval or a tool result, and the browser then sends a new request to continue it.
- **Proposed.** `afterTurn` fired at every pause with the outcome `awaiting`, then again at the end.
- **Why not.** The worry was hooks firing several times for what a person sees as one reply, which is what happens when a turn is counted by requests. A hook that bills, notifies or logs would have to guard against that every time.
- **Chosen.** A turn is one person's message through to the finished reply. A request that resumes it is the same turn. `beforeTurn` and `afterTurn` each fire once.
- **Lesson.** Define a lifecycle event by what is saved, not by how many requests carried it. "Once" has to mean once.

## 5. Approval and mode controls in the chat composer

- **Situation.** People needed a way to stop being asked about the same tool, and apps wanted chat modes such as plan and build.
- **Proposed.** A mode menu in the composer with the Auto-approve switch inside it.
- **Why not.** The owner had already removed Auto-approve from the composer: a setting someone picks once doesn't earn a permanent place beside the text box. The mode menu also arrived as a PR before he had seen any options.
- **Chosen.** "Allow once" and "Allow for this chat" on the approval card, where the question is asked. A chat's `mode` is a plain value core passes along and never reads. A mode picker waits until the owner picks from mockups.
- **Lesson.** Put a control where the person meets the question, not where there is room. For anything a person sees, show mockups and get a pick before building.

## 6. A new field type for each field kind

- **Situation.** Apps needed money, duration, percent and similar fields that store, show and edit values their own way.
- **Proposed.** A new field type per kind, `{ type: 'money' }`, beside Payload's own types.
- **Why not.** Every plugin, helper and generator that walks fields would have to learn a second set of type names, and Payload already has a pattern for this: `slugField()` is a function that returns ordinary fields.
- **Chosen.** Each kind is a factory such as `moneyField()` that returns normal Payload fields. Normal field props pass straight through, with no `overrides` callback. The kind is marked in `admin.custom.frogbot.kind`, which survives the trip to the browser.
- **Lesson.** Extend with the precedent's own building block before inventing a new one. A new type, key or shape costs every piece of code that reads the old ones.

## 7. Wrapping or keeping what Payload already does

- **Situation.** Two kinds of feature: lookups (showing a related record's field) and "created by" / "updated by", which FrogBot had built as field kinds before Payload 4 shipped them.
- **Proposed.** A `lookupField()` helper, plus formula, count and rollup kinds. For authorship, keep FrogBot's two kinds and turn Payload's built-in stamping off.
- **Why not.** Payload's virtual path field already does lookups, and Payload 4 stamps `createdBy` and `updatedBy` on every collection. A FrogBot wrapper or a second authorship system is code to maintain that differs from the docs developers read.
- **Chosen.** Developers write Payload's virtual path field and FrogBot's cell draws it with the source field's cell. Formula, count and rollup were dropped. FrogBot deleted its authorship kinds, used Payload's, and shipped a migration for the old values.
- **Lesson.** When the precedent has the feature, use it as is, and delete ours when the precedent catches up. Use Payload's defaults in new Payload features wherever possible.

## 8. What an empty value shows

- **Situation.** A money column in a list, with some records that have no amount.
- **Proposed.** Payload's placeholder, `<No Amount>`, for empty values.
- **Why not.** A placeholder is noise in a table of numbers, and it blurs "no value" and "zero". Airtable shows nothing, and conflating blank with zero is a known spreadsheet bug.
- **Chosen.** Empty, `null` and `undefined` render nothing. `0` renders like any amount, `$0.00`. Formulas and rollups keep empty distinct from zero.
- **Lesson.** Empty is not zero, and an empty cell shows nothing. Pick the simplest rule with no special cases, and check it against the product people already use for that job.

## 9. An agent to fill one field

- **Situation.** An AI field fills its value from other fields, for example a summary of a support ticket.
- **Proposed.** An agent fills the value through a queued job, with state stored in a group beside the field, tools available, and concurrency handling.
- **Why not.** Filling one field from a prompt doesn't need an agent, tools or a run loop. Every extra part is something that can stick, race or cost money.
- **Chosen.** `aiField({ name, inputs, prompt, model? })` calls `req.frogbot.generateText` once, as chat titles do. No agent and no tools. A run a user starts obeys that user's AI access.
- **Lesson.** Keep a feature as simple as its job. Reach for the smallest primitive that does it, and add machinery only when a real case needs it.

## 10. Supporting every Payload surface

- **Situation.** FrogBot runs on Payload, so Payload plugins and `globals` could be made to work in it.
- **Proposed.** Tickets to make third-party Payload plugins run in FrogBot, and to expose `globals` in FrogBot's config.
- **Why not.** FrogBot has its own plugins and its own idea of an app. Supporting another ecosystem's plugins is work for users nobody has, and every exposed surface is one to keep working.
- **Chosen.** No work for Payload plugins until users ask. `globals` stays out of FrogBot's public config type; core strips the empty array a Payload plugin adds and rejects a non-empty one.
- **Lesson.** Following the precedent's design is not the same as exposing all of it. Keep the public surface to what FrogBot means to offer.

## 11. A default AI provider

- **Situation.** A new app with no AI provider configured.
- **Proposed.** Pick one by default, so AI features work out of the box.
- **Why not.** Many people will use FrogBot with no AI at all. Choosing a vendor for them adds a dependency, and possibly a bill, that they didn't ask for.
- **Chosen.** AI is optional. Nothing picks a provider unless the developer chooses one, and features that need AI say so.
- **Lesson.** Turning a feature on by default (case 23) is different from choosing a vendor or a cost for someone. Never make the second choice for them.

## 12. Tying the SDK to Next.js

- **Situation.** The browser SDK and app frontends.
- **Proposed.** Assume the frontend is the Next.js app FrogBot ships with.
- **Why not.** FrogBot is meant to work with any frontend in the long run. Code that assumes Next.js makes that harder with every feature.
- **Chosen.** The SDK works in any frontend, with `frogbot` as a type-only dev dependency at most.
- **Lesson.** Don't couple a public piece to one framework because it is the one in use today.

## 13. A one-off component for one screen

- **Situation.** A plugin screen (API keys) needed buttons, a dialog and tooltips.
- **Proposed.** Re-export Payload's `Button`, `Modal` and `Tooltip` under `@frogbotai/ui/admin` so the screen keeps its look with no changes. Elsewhere, adding a variant to a shared component for one consumer.
- **Why not.** FrogBot is building one elegant, consistent component library. A second set of buttons, or a variant for one screen, makes the library a pile of special cases.
- **Chosen.** The screen was rebuilt with FrogBot's own `Button`, `Dialog`, `Tooltip` and icons, even though it looks different. A change one consumer needs is made in the shared component itself.
- **Lesson.** Use and improve the shared component. One way to draw a button beats a screen that didn't have to change.

## 14. FrogBot's styles beating the app's

- **Situation.** An app's own CSS, for example Tailwind classes, lost to FrogBot's UI styles.
- **Proposed.** Accept it and document that apps need extra specificity to win.
- **Why not.** App CSS beating FrogBot is the point: the app is the developer's. Making them fight specificity is a tax on every customization.
- **Chosen.** FrogBot's UI CSS sits in a cascade layer, as Payload does, so any app style overrides it with no extra specificity.
- **Lesson.** The developer's code wins over FrogBot's defaults. Fix the mechanism rather than document the workaround.

## 15. Access rules that core ships

- **Situation.** Reviews kept reporting that a collection, a memory scope or a workspace had no access rule, so anyone signed in could read it.
- **Proposed.** Core ships default access rules (owners only, or anyone who can read the chat), and findings that lack them are filed as bugs.
- **Why not.** Core can't know an app's business rules. Any default is wrong for some app, and a hidden rule is worse than a visible one the developer writes.
- **Chosen.** Core and plugins ship no default access rules. Where a resource is shared, the app supplies `access` functions, split into read and write, with the owner of the resource always allowed. A shared resource is refused until the app writes its rule. An access finding is a bug only when code skips a rule the app did write.
- **Lesson.** Access is the app's. Give developers a plain function to write the rule, refuse until they do when the risk is real, and never guess the rule for them.

## 16. Guardrails for one kind of app in core

- **Situation.** A production gateway template with API keys and roles: who may rotate a key, and what a key may change on its owner's account.
- **Proposed.** Build those protections into core and the API keys plugin, so every app gets them.
- **Why not.** Core is a framework of building blocks, not every feature and every security guarantee out of the box. The right limits depend on the kind of app, and the template is the example people copy.
- **Chosen.** The guardrails live in the template's own code. Core and plugins stay generic and composable. A template change never changes core or a plugin without the owner's approval; a real core bug found on the way, such as a percent-encoded route skipping access, is fixed in core.
- **Lesson.** Opinionated rules for one kind of app go in that app's template. A plugin may offer a small helper the developer imports, off by default, only when it is broadly needed.

## 17. Comments and activity in one feed

- **Situation.** Records needed comments, a history of changes, and notifications.
- **Proposed.** A comments field that mixes in the change history as one Activity feed, and renaming the shipped `activityField()` to `auditHistoryField()`.
- **Why not.** A developer may want comments without activity, or activity without comments. One mixed feed decides that for them, and the rename broke a name that already shipped and worked.
- **Chosen.** Three plugins: audit log keeps `activityField()`, a comments plugin adds `commentsField()` with comments only, and notifications stand alone. Each field works alone anywhere in `fields`, or with the other as tabs inside a Payload `tabs` field. Every placement works and looks right with no extra setup.
- **Lesson.** Ship building blocks a developer composes, not a bundle. Each piece works alone, and putting them together uses the precedent's own layout tools. The same goes for plugins: AI-only plugins are named `plugin-ai-*`, and none are merged.

## 18. A plain text comment box

- **Situation.** The comment box for records, and how collections that want different formatting get it.
- **Proposed.** Plain text with @mentions as the least code, then a comment editor set once in the comments plugin.
- **Why not.** Payload's rich text engine is one of its main strengths, and FrogBot already ships it. Different collections will want different editor features, and a single plugin-wide editor can't do that.
- **Chosen.** Comments are rich text through Payload's Lexical, with a new mention feature any rich text field can use. The editor follows Payload's own cascade: the app's root editor, then the plugin's, then the field's.
- **Lesson.** Build on the precedent's strongest feature instead of a lesser version of it. When different callers need different setups, reuse the precedent's override cascade.

## 19. A new plugin for something that already exists

- **Situation.** Automations needed a run history people can check, and some apps send outgoing webhooks.
- **Proposed.** A run history plugin with its own view, or a view per template. A `plugin-webhooks` with endpoints, signing and a delivery log.
- **Why not.** The jobs collection already holds every run. A new plugin over it is a second place for the same data. Outgoing webhooks are about ten lines in a job, and jobs already retry.
- **Chosen.** Run history is the jobs collection: an app that wants it unhides it, and FrogBot makes that list good when it is shown. Outgoing webhooks are a recipe in the skill reference.
- **Lesson.** A plugin has to earn its place. If an existing collection or a short recipe does the job, improve that instead.

## 20. API key limits inside the API keys plugin

- **Situation.** Each API key needed its own spending cap and model list, inside its owner's.
- **Proposed.** The first issue put a key's cap and model list in the API keys plugin, next to a separate user budget in the AI policy plugin: two budget systems. The obvious way to make it one was to fold the AI policy into the API keys plugin.
- **Why not.** Two budget systems means two checks and two resets. Folding them together fails too: apps want per-user AI limits even with no API keys at all.
- **Chosen.** Separate plugins. The AI policy plugin limits users, and limits keys too when the API keys plugin is present, in any order. The keys plugin never names it.
- **Lesson.** Split two features when one is useful without the other. Plugins find each other; they don't require each other.

## 21. The first run of a polling trigger

- **Situation.** An agent starts watching an inbox that already holds 5,000 emails. The first check has no cursor.
- **Proposed.** Replay recent items on the first check, as several pieces did (up to 100 emails, with attachments).
- **Why not.** Someone who starts a trigger expects to get what happens from then on, not a backlog. One new trigger could mean 100 agent runs.
- **Chosen.** The first check records "now" and dispatches nothing. Later items fire one call each.
- **Lesson.** Do what the person starting the feature would expect, even when some existing integrations behave otherwise.

## 22. Guarding the developer against their own app

- **Situation.** A template's seed button wipes sample collections and creates a test login with a published password.
- **Proposed.** Turn the button off in production unless an environment variable allows it.
- **Why not.** Seeding is for local testing. Developers change or remove it before they deploy, and a production switch adds an option and a surprise for a case the developer controls.
- **Chosen.** The seed button works as Payload's does. Seeding only ever adds sample records to an empty app.
- **Lesson.** Trust the developer with their own app and spend guardrails on end users and agents. Don't add options to protect a developer from a step they own.

## 23. A feature that ships off

- **Situation.** The "Made with FrogBot" badge on apps hosted by FrogBot, and other features with an opt-in switch.
- **Proposed.** New features shipped off by default, to be turned on "later", and the badge first shipped with no option to turn it off.
- **Why not.** FrogBot has no users to break, so an off-by-default feature mostly goes unseen. A feature that is on must also be easy to turn off.
- **Chosen.** The badge is on by default and `dojo({ badge: false })` turns it off. Features ship on with sensible defaults rather than off "for later".
- **Lesson.** Default on, with one boolean to turn it off. An opt-in nobody knows about is a feature nobody gets.

## 24. What a sign-in or an agent may change

- **Situation.** The CLI signs in with an API key, agents act through keys and tools, and an agent in the browser extension can call a settings tool.
- **Proposed.** Let the agent's settings tool also change the permission mode and blocked sites, so an agent that wants plan mode doesn't have to ask.
- **Why not.** An agent that can switch itself to auto-approve or unblock a site defeats the safety rails it sits behind. Routine work is different: making an agent ask a person for it is friction with no safety gain.
- **Chosen.** A sign-in can do what the person can, including minting keys, and a new key is never broader than the sign-in that made it. Keys survive sign-out, and revoking a sign-in offers to revoke the keys it made, checked by default. An agent may read safe settings but change only harmless ones (theme, web search provider), never permission modes, grants or blocked sites.
- **Lesson.** A credential acts as the person and can only narrow from there. Safety rails, and money, stay with the person.

## 25. A second deploy command

- **Situation.** The CLI had `frogbot deploy`, `frogbot share` and `frogbot dojo apps share` for shipping an app to FrogBot's hosting.
- **Proposed.** Keep them, or go further and add top-level `frogbot env` and `frogbot domains` as Vercel does.
- **Why not.** Three commands for one job confuse people and agents. Top-level hosting verbs would blur the line between the open-source framework and the hosting product.
- **Chosen.** `frogbot deploy` is the one command that ships. `share` commands went away. Hosting account things stay under `frogbot dojo <noun>`.
- **Lesson.** One command per job, and product-specific verbs under their product's name.

## 26. Keeping the old shape for compatibility

- **Situation.** Designs where the better shape breaks the current one, such as a provider config that should be a union of credential modes.
- **Proposed.** Keep the old shape, add an alias, or write a migration guide and deprecation path.
- **Why not.** FrogBot is in beta with no users to break. Compatibility code keeps the worse design alive and adds paths nobody uses.
- **Chosen.** Make the most proper design and break the old one. Mark the commit with `!`. Listing breaking changes in release notes is fine; engineering around them is not.
- **Lesson.** With zero users, choose the best design every time. Don't ask about breaking changes and don't build shims.

## 27. Tools a plugin adds without being asked

- **Situation.** The MCP plugin needed tools that edit one block of a page at a time.
- **Proposed.** The plugin adds the block tools itself whenever a collection has a blocks field, with options to adjust which ones.
- **Why not.** Tools that appear by themselves are magic. A developer reading the config can't see where they came from, and each adjustment needs one more option to tune the magic.
- **Chosen.** `blockTools({ collections })` is a factory the developer imports and lists in `mcpPlugin({ tools })`, or in an agent's `tools`. Nothing is added unless it is listed.
- **Lesson.** Composability over configurability. Ship a piece the developer imports and places, not a behavior they switch on and then tune.

## 28. False to remove a slot

- **Situation.** The chat composer got component slots. An app may want to remove a control, such as the mic button.
- **Proposed.** Let a slot take `false` to remove the control.
- **Why not.** It gives a slot's value a second meaning that Payload's component slots don't have, and a component that returns `null` already removes the control.
- **Chosen.** A slot takes a component and nothing else. To remove a control, pass a component that returns `null`.
- **Lesson.** Don't add a special value for something the normal value already says.

## 29. A slot placed after an optional element

- **Situation.** The chat header needed a place for apps to add their own controls, such as a folder menu or a breadcrumb.
- **Proposed.** An `afterAgentPicker` slot, as Payload names its `before…` and `after…` slots.
- **Why not.** The agent picker isn't always there, so the slot's anchor can vanish. An app that wants its own breadcrumb or menu needs to replace the title anyway, and one replaceable slot leaves room to change the design later.
- **Chosen.** One replaceable `ChatTitle` slot, with the agent picker inside it. The same rule covers the whole composer: a leaf control such as a button is replaced, a container such as a menu takes added items, and a container also gets one full replacement as the way out.
- **Lesson.** Replace a leaf, add items to a container, and never anchor a slot to something that may be absent.

## 30. A template string with placeholders

- **Situation.** A tool call shows a one-line summary in chat, such as "Read 3 files".
- **Proposed.** `summary: { one, other }`, two strings with a `{count}` placeholder that core fills in.
- **Why not.** It is a small template language to learn and for core to parse. Payload's `label` already solves this with a string or a function.
- **Chosen.** `summary` is a string, a string per language, or a function that gets the calls, the same shape as Payload's `label`. A tool with no summary gets a sensible default line with no code.
- **Lesson.** When a value sometimes needs logic, take a string or a function, as the precedent's labels do. Don't invent a template syntax.

## 31. A config flag for a different look

- **Situation.** The admin sidebar was being tightened for apps with many collections.
- **Proposed.** A `rail` option that keeps every collection as an icon when the sidebar is collapsed, plus a search row that needed its own new option.
- **Why not.** It adds knobs to the config for one look, and nobody had seen a mockup of it. An app that wants a different sidebar can override the component. A collapsed sidebar that lists every collection gets long; the collapsed state is meant to show only the top items.
- **Chosen.** No new options. The sidebar got tighter rows and a proper phone drawer, and the collapsed sidebar still shows only the top items.
- **Lesson.** A different look is a component override, not a new config option. Check what the collapsed, empty or small state is for before filling it.

## 32. Where a per-person setting lives

- **Situation.** People can choose how much detail the chat shows for tool calls.
- **Proposed.** The default in the root config, the person's choice in the browser's local storage, and the picker in the composer.
- **Why not.** The right default differs per agent, so the root is the wrong level. A choice kept in the browser is lost on the next device. The composer is already crowded and this is not a per-message choice.
- **Chosen.** The default is an option on the agent, the person's choice is saved with their account preferences so it follows them across devices, and the picker is on the account page.
- **Lesson.** The default sits on the thing it describes, a person's choice follows the person (their saved preferences, never the browser alone), and a rarely changed setting goes on a settings page.

## 33. Limits and guards nobody asked for

- **Situation.** Several agent features came with protective extras: a timeout on one agent consulting another, a cap on how many memories a cleanup job may delete, and a scheduled agent that skipped real actions unless confirmed.
- **Proposed.** Ship them as safe defaults.
- **Why not.** No app asked for them and the precedent has none. An arbitrary number becomes a bug the first time real work crosses it, and an agent that was set up to do a job should do that job.
- **Chosen.** They were dropped. A limit is added when the precedent has it or a real app hits the problem, and then it is the app's to set.
- **Lesson.** Don't add a cap, timeout or guard that no app asked for and the precedent doesn't have. This is case 22 applied to agents: what the developer set up runs as set up.

## 34. A new API for events

- **Situation.** Plugins such as mentions and notifications need to react when something happens in another part of the app.
- **Proposed.** A `frogbot.emit()` event API with listeners.
- **Why not.** Jobs already do this: something happens, a job is dispatched, and whoever cares handles it. A second mechanism is one more thing to learn, retry and debug.
- **Chosen.** Dispatch a job. What triggers a mention or a notification is configured in code.
- **Lesson.** Before a new primitive, look for the lowest existing one that does the job.

## 35. Automatic behavior reaching the app's own jobs

- **Situation.** FrogBot runs its own background jobs with no setup, so chat and automations work out of the box.
- **Proposed.** The same runner also picks up every queue, including the jobs the app defines.
- **Why not.** That is too much magic. A developer who knows Payload expects their own jobs to run the way Payload says, and would not guess that something else is already running them.
- **Chosen.** FrogBot's runner runs only FrogBot's own queue. The app's jobs run as they do in Payload.
- **Lesson.** Automatic behavior stops at FrogBot's own things. What the developer defines works the way the precedent documents.

## 36. Payload showing through in app code

- **Situation.** FrogBot is built on Payload, and some arguments handed to app code still carried Payload's own objects, such as `req.payload` and the argument of a migration.
- **Proposed.** Leave them, because they work and Payload developers know them.
- **Why not.** If apps are written against Payload's objects, FrogBot can never change what is underneath, and there are two names for one thing. A person building on FrogBot should not have to know Payload is there.
- **Chosen.** App code reaches the app through `req.frogbot` only, and migrations get FrogBot's own arguments. Using Payload inside FrogBot is fine as long as it stays inside.
- **Lesson.** Payload is the engine and the precedent, not the surface. Everything a developer writes against carries FrogBot's name.

## 37. An inherited option nobody should use

- **Situation.** Payload has options FrogBot replaces or doesn't use, such as per-collection `useAPIKey` when FrogBot has its own API keys.
- **Proposed.** Leave them in the types and tell people in the docs not to use them.
- **Why not.** Coding agents find options through the types, not the docs. An option that is visible gets used, and then there are two ways to do one thing.
- **Chosen.** Options FrogBot doesn't use leave the types and the docs. Setting `useAPIKey` stops the app at startup with a message that points to the API keys page.
- **Lesson.** An option FrogBot doesn't use is removed from the types and docs, and fails loudly with a pointer if someone sets it anyway.

## 38. Payload's token names as the theme API

- **Situation.** Apps need to restyle the admin: brand color, radius, dark mode.
- **Proposed.** Reuse Payload's color tokens as the restyle API with no layer on top. This was the owner's own earlier ruling.
- **Why not.** A restyle should be one plain CSS file anyone can read. Payload's token names are internal to Payload, and the design system is drawn in roles and color ramps, not in those names.
- **Chosen.** FrogBot has its own role variables (background, foreground, primary and so on, in the shadcn style) and color ramps, and maps them to Payload's tokens inside. Core carries the full FrogBot look. When the design system doesn't give a value, an agent asks the designer and doesn't invent one. This replaces the earlier "reuse Payload's tokens" ruling.
- **Lesson.** Names a developer writes are FrogBot's own, even where the engine has names for the same thing. The owner's newer ruling wins over his older one.

## 39. A setting for the default view

- **Situation.** A collection can have several views (list, board, calendar, gallery), and one opens first.
- **Proposed.** A `defaultView` option, with the board opening first where a collection has one.
- **Why not.** The order of the views already says which comes first, so a separate option can only disagree with it.
- **Chosen.** The first entry in `admin.views` is the default. A collection with no views config has the list only. The tab a person last used is remembered for that person.
- **Lesson.** Let order or presence carry the meaning before adding an option.

## 40. Marking a record done by matching a value

- **Situation.** Views need to know when a record is done, to dim a card and to show a Complete button.
- **Proposed.** `done: { field: 'stage', equals: 'won' }`: a field and the value that means done, so it works for checkboxes, selects and radios.
- **Why not.** Value matching is magic. In Asana and Airtable, done is a checkbox and the stage is a different thing; the Complete button flips a boolean.
- **Chosen.** `admin.useAsDone: '<checkbox field>'`, named like Payload's `useAsTitle`. Stage belongs to `groupBy`. "Moving to this stage marks it done" is an automation the app writes.
- **Lesson.** Find the primitive (here a boolean) and name the option the way the precedent names the same kind of option. Leave the combinations to the app.

## 41. A new name where the precedent has one

- **Situation.** Board and gallery cards show an image.
- **Proposed.** A `cover` key: `cover: true` on upload collections and `cover: 'field'` on a view. An earlier ruling had even chosen `cover` and removed Payload's `useAsThumbnail`.
- **Why not.** It wasn't clear what `cover: true` did, and Payload had already solved this with a name developers know.
- **Chosen.** `cover` was dropped. The collection's `admin.useAsThumbnail` is Payload's, a view can override it with its own `useAsThumbnail`, and `thumbnailFit` picks crop or fit. Unset, it keeps Payload's behavior.
- **Lesson.** Before naming a key, look for the precedent's name for the same thing. If you have to explain what a key does, it is the wrong key. A ruling can be reopened when a clearer name turns up.

## 42. A view switcher that only changes the layout

- **Situation.** A collection with several views needs a way to switch between them.
- **Proposed.** Payload's segmented toggle, extended with an icon per layout.
- **Why not.** A view is not a layout. Its filters, sort and columns belong to it, and people expect each view to keep its own, as Asana's tabs do.
- **Chosen.** Named tabs with an optional icon. The config sets each view's defaults, and a person's changes are saved for that person and that view in Payload preferences. A view's config stays plain data so that a later "add view" can store the same object. Building that screen waits until users ask.
- **Lesson.** A view is a named, saved setup. Keep what the config declares as plain data, so the UI can later create the same thing.

## 43. The same thing shown twice

- **Situation.** Three screens repeated what was already visible: a breadcrumb in the top bar beside the sidebar that shows the same collection, a record title in both the side panel's bar and its body, and an agent name bubble on every chat message.
- **Proposed.** Keep them, or move the repeated label somewhere else on the screen.
- **Why not.** The person can already see it. A second copy is noise, and moving it keeps the noise.
- **Chosen.** The top bar shows only the page title, with no breadcrumb, even when a record is open in the side panel. The side panel shows a title once. The per-message agent bubble was removed and not added anywhere else.
- **Lesson.** Show a thing once. When a label repeats what the screen already says, delete it; don't find it a new home.

## 44. A screen designed from the data

- **Situation.** The first-app skill builds admin screens: a dashboard, record pages, lists.
- **Proposed.** A dashboard that is a grid of every collection, read-only values drawn as disabled inputs, and whichever view the config happened to list first.
- **Why not.** That is the data model drawn on a screen, and nobody uses an app that way. Without starting from how the person uses it, the rest is guessing.
- **Chosen.** Start from who opens the screen and what they do there, then pick the pieces. Read-only data is shown as text, never as a greyed-out input. Tasks get check circles through `useAsDone`. The skill lists the UI pieces by name so an agent picks from them.
- **Lesson.** Start from who opens the screen and what they do there. The data model is not a layout.

## 45. A number or rule nobody checked

- **Situation.** Designs arrived with defaults and limits that were guesses: a character cap another AI had picked, how a collapsed sidebar "usually" behaves, how a known product stores a date, which content type an error response should carry.
- **Proposed.** Ship the guess, or ask the owner to choose between options he has no way to judge.
- **Why not.** A guess reads the same as a fact once it is in a spec. These are solved problems, and the products people already use have answered them.
- **Chosen.** Look at the reference product or the saved research first, and for an agent or API question check Payload, OpenCode and TanStack Start. If the answer is there, use it and don't ask. If it isn't, say what is unknown and go find out. A number picked by another AI, or by an "expert" reviewer, is not evidence.
- **Lesson.** Check the product people already use, or the saved research, before asserting or asking. A solved problem is not an owner decision.

## 46. The skill questioning the person

- **Situation.** The first-app skill needs to know what to build.
- **Proposed.** A list of setup and design questions, and "if you can't tell, ask the user".
- **Why not.** Many similar questions are tedious and stiff, and the person came for an app, not a form.
- **Chosen.** The agent answers the design questions itself. The flow has one optional question, asked warmly, about how people will use the app day to day, with one-click answers and "Skip, you decide". When skipped, the agent states its assumption in one line and goes on.
- **Lesson.** An agent answers what it can and asks at most one optional, easy question. Each question has to earn the better result it buys.

## 47. Temporary code to remove later

- **Situation.** A feature depended on another one that hadn't merged yet.
- **Proposed.** A temporary screen and a docs note to bridge the gap, to be removed when the other feature landed.
- **Why not.** Nothing is released until the set is done, so a gap costs nothing. Temporary code is a debt someone has to remember to pay.
- **Chosen.** Leave the feature incomplete, note the gap in the PR, and build the real thing when its dependency lands.
- **Lesson.** Leave a gap rather than write code someone has to remember to remove.

## 48. An error that stops at the error

- **Situation.** Error responses were being redone so that coding agents can recover by themselves.
- **Proposed.** Stable error codes with clearer messages.
- **Why not.** A clear message still leaves an agent searching for the fix. TanStack Start's errors link to the place that explains them, and that link is the part that makes them useful.
- **Chosen.** Every error code links to the docs page and heading that fixes it. The most common ones also list causes and fix steps. `pnpm check errors` fails on a missing or dead link.
- **Lesson.** Every error points to the docs page and heading that fixes it, and a check keeps the links alive.

## 49. Asking for a ruling on a summary

- **Situation.** Agents asked the owner to pick options for a new config, and to merge a feature, from one-line descriptions.
- **Proposed.** "D4: A or B", with a sentence for each option.
- **Why not.** The shape of an API can't be judged from a sentence about it. Guessing now and hoping for the best later is how a wrong shape ships.
- **Chosen.** A config proposal shows the exact code a developer would write for each option, next to what exists today, with every property, its type, its allowed values and its default. A feature is reviewed through its real docs and examples before it merges, and docs state what is true now.
- **Lesson.** Show the exact thing a developer will write, complete, before asking for a ruling or a merge.

## 50. Thirty new options for one feature

- **Situation.** A plan for the SaaS-style views proposed about thirty new config options.
- **Proposed.** Add them all, since each one had a use.
- **Why not.** Most were covered by something that exists, or would never be changed by a real app, or only needed a good default. Every option is something a developer and an agent must read past.
- **Chosen.** Three questions for each option: does something existing cover it, would a real app change it, and does it only need a good default? What survived was small: a `Card` slot, a search API and Payload preferences for per-person state.
- **Lesson.** Run every proposed option through those three questions and keep only what survives. This is the working form of "leave it out until an app needs it".

## 51. Server wiring in the developer's code

- **Situation.** Early FrogBot needed a way to start an app.
- **Proposed.** The developer writes the bootstrap, such as `await app.listen(3000)`, and installs a separate CLI package.
- **Why not.** An agent framework should feel like Next.js: write the config and go. Every extra file or package needs a reason, and Payload has no separate CLI package either.
- **Chosen.** `frogbot dev` starts everything from the config. The `frogbot` command ships inside the core package.
- **Lesson.** Write the config, run one command. Every extra step a developer takes has to justify itself.

## 52. AI calls on a side namespace with string model names

- **Situation.** Developers call AI models directly and choose which models an app may use.
- **Proposed.** A `.direct` namespace for the calls, model allowlists as strings such as `'openai:gpt-4o'`, and the AI SDK's provider objects passed straight in.
- **Why not.** Payload puts its operations on the main object, so a side namespace is a second place to look. Strings get no autocomplete and no validation. Taking one SDK's objects in the config ties FrogBot to that SDK.
- **Chosen.** AI operations sit on the FrogBot object beside the data operations (`req.frogbot.generateText`). Providers are a map keyed by FrogBot's own provider names (`openai: true` reads the key from the environment), and model IDs are typed.
- **Lesson.** Operations live on the main object, as the precedent's do. Anything a developer types gets autocomplete, and no vendor's types appear in the config.

## 53. Tools defined with another library's helper

- **Situation.** Developers define the tools an agent can call.
- **Proposed.** Use the AI SDK's `tool()` helper and wrap the result.
- **Why not.** Payload's configs are plain typed objects. A developer should not import one library's tool and also learn FrogBot's.
- **Chosen.** A tool is a plain typed object, like a collection config. The developer never imports the AI SDK to define one.
- **Lesson.** A FrogBot thing is a typed plain object. The developer never imports the library underneath to make one.

## 54. A shared runner for hook calls

- **Situation.** Every operation runs the same sequence of hooks around its work.
- **Proposed.** A shared lifecycle runner (`runOperation`, `prepare`, `plan`) so the sequence is written once.
- **Why not.** It makes each operation hard to read and buys nothing but less repetition. Payload writes each operation out in full.
- **Chosen.** Each operation calls its hooks inline. The runner was deleted.
- **Lesson.** In core's own code, readable beats DRY. Write each operation out, as the precedent does.

## 55. Many hooks with mixed names

- **Situation.** The gateway needed points where an app can step in.
- **Proposed.** A long list of hooks and validators, some named `on…`, plus a separate idea called middleware.
- **Why not.** Nobody could name a user for most of them, and mixed names hide when each one fires. Comparable gateways manage with about four.
- **Chosen.** A few hooks, each with a real use case, all named `before…` or `after…` and all called hooks. What was called middleware is just a hook that runs before the upstream call.
- **Lesson.** A hook needs a real use case, and its name says when it runs. One word for the concept.

## 56. Logic written inside an endpoint

- **Situation.** The API keys plugin needed a rotate action.
- **Proposed.** A rotate endpoint with its own flow.
- **Why not.** Logic inside an endpoint can't be reused by the Local API, a job or another endpoint, and it drifts from the code that does the same thing elsewhere.
- **Chosen.** Rotate is the existing mint and revoke services put together. Across FrogBot, the logic lives in a service and the endpoint is a thin wrapper.
- **Lesson.** Put the logic in a service and keep the endpoint a wrapper. A new action is usually two existing services combined.

## 57. A FrogBot prefix on every name

- **Situation.** FrogBot's public types and packages needed names.
- **Proposed.** `FrogbotPlugin`, `FrogbotRequest` and a core package called `@frogbot/core`.
- **Why not.** Payload calls them `Plugin` and `CollectionConfig`, and its core package is just `payload`. A prefix on everything is noise.
- **Chosen.** Types carry no prefix unless Payload's own name has one. The core package is `frogbot`.
- **Lesson.** Name things as the precedent names them. A brand prefix adds nothing.

## 58. A new feature bent to fit the precedent's options

- **Situation.** The board view needed a way to say which field groups its columns.
- **Proposed.** Fit it into Payload's existing list settings, as `admin.groupBy` plus overrides.
- **Why not.** That is working out how to hack Payload, not what is best for the person using FrogBot. Payload has no board, so its list options are the wrong starting point.
- **Chosen.** A `views` array where each view carries its own settings. The mapping onto Payload happens inside.
- **Lesson.** Match the precedent where it already has the feature. Where the feature is new, design it from the FrogBot user first and map it to the engine afterwards.

## 59. Fixing an edge case nobody has hit

- **Situation.** A review found that an async field hook can change a value after validation has run.
- **Proposed.** A fix, or at least a ticket to track it.
- **Why not.** Payload has the same behavior and documents it. No user has hit it, and a fix adds code for a case that may never happen.
- **Chosen.** It is documented, with no fix and no ticket, until a real user runs into it.
- **Lesson.** When the precedent lives with an edge case, document it and move on. Fix it when someone real hits it.

## 60. A separate registry for tool UI

- **Situation.** A tool call can draw its own component in chat.
- **Proposed.** A separate map from tool names to components, written by hand or discovered automatically.
- **Why not.** A developer looks at the tool to see everything about the tool. A second registry has to be kept in step with it.
- **Chosen.** The tool definition takes an optional `component` path. Paths go through a generated import map, as Payload's component paths do, and a tool with none gets the default renderer.
- **Lesson.** What belongs to a thing is set on that thing. Components are given as paths and resolved through the import map.

## 61. Two things to set up for one outside service

- **Situation.** An app that sends email through a service and also lets agents use that service needed an email adapter, a piece, and for chat platforms a channel adapter too.
- **Proposed.** Keep them separate, with credentials typed into the admin.
- **Why not.** It is the same service and the same key set up two or three times. The people building on FrogBot write code for colleagues who won't configure credentials in a UI.
- **Chosen.** A piece is the one way to connect to an outside platform: its actions, triggers, channel and email all come from it. Credentials are set once, in code. A connection is the piece plus whether people may sign in with OAuth, bring their own key, or both.
- **Lesson.** One outside service is one thing to configure, once, in code.

## 62. Patching a dependency

- **Situation.** A bug or a missing feature turned out to live in a dependency, more than once in Payload itself.
- **Proposed.** A patch file applied at install time.
- **Why not.** A patch doesn't reach the apps people create, it breaks on the next upgrade, and each one so far was for a fringe case.
- **Chosen.** No patches. If a change needs one, it is out of scope: change FrogBot's own code instead and report the bug upstream with a reproduction.
- **Lesson.** Never patch a dependency. Change our side, and report the bug where it belongs.

## 63. A separate setup for each surface

- **Situation.** FrogBot's UI runs on the web, in the browser extension and on other surfaces, for admins and for end users.
- **Proposed.** An admin config plus a separate end-user UI config, a purpose-built app for each surface, and a second UI package for general components.
- **Why not.** Developers would configure the same app several times, and each surface would be rewritten from scratch. Payload has one UI package.
- **Chosen.** One config gives the admin for every surface, and admins simply see more of it. There is one UI package, `@frogbotai/ui`, and surfaces differ through slots.
- **Lesson.** One config and one UI package serve every surface. An admin is the same app with more permissions.

## 64. A model its source marks deprecated

- **Situation.** models.dev marked four Bedrock models `deprecated` while Bedrock still served them. The catalog sync dropped them, and every app that listed them stopped at startup (ticket frogbot-1207).
- **Proposed.** Keep them in the catalog, and say nothing when an app lists one by name: the developer chose it (DR-185 overruled this).
- **Why not.** The developer should hear that a model may stop working, but a deprecation label is not a retirement. Any new option, field or hidden model would change the model API people already use.
- **Chosen.** Deprecated models stay in the catalog and work exactly as before. An app that names one gets one warning in the logs. A model stops the app only once it is truly retired: the provider stops serving it or the source drops it (DR-185).
- **Lesson.** Deprecation is a log warning, never a new option or a changed model API.

## Template

```markdown
## <n>. <The problem, in a few words>

- **Situation.** <What needed designing.>
- **Proposed.** <What was built or suggested, and why it looked reasonable.>
- **Why not.** <The owner's reason, in plain words.>
- **Chosen.** <What was decided.>
- **Lesson.** <The general point that applies to the next design.>
```
