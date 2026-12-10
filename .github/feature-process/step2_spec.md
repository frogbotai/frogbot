# Step 2: Spec

A fresh drafter writes `step2_spec.md` from `issue.md` and the research Summary. The spec is the owner's main gate. The coordinator brings it to the owner in chat, as in [Asking the owner](#asking-the-owner); the owner never opens a file to answer.

- Start with `## Brief`: at most 100 plain words, with no code or paths. Say what changes for the person using it (before and after), what the owner is asked to choose, and the main risk. Write it the way you'd explain it to a colleague in chat. It is often all the owner reads.
- Copy the research Summary's rulings into `## Rulings` word for word: the same rows, or the same `none (read: …)` line.
- Number the requirements, and make each one testable.
- `## Core changes` lists every change under `packages/frogbot`, or says `None.`. For each, name its generic seam and the existing hook, collection hook, access function or export that can't do the job; decide with [Core or plugin](../../CONTRIBUTING.md#core-or-plugin). `pnpm check ticket-docs` fails a Draft spec without it.
- Name the precedent that fits the ticket: Payload for app-builder work, OpenCode v2 for agent-harness work (DR-041), and Claude for Chrome as well for Sidekick's browser tools. Where FrogBot does what it does, say so under `## Following <precedent>` with `path:line`; the owner may veto any line. A recommendation equal to the precedent is not a card: it goes there.
- `## Public API` lists everything new or changed that a developer will write or read: each config key, hook, option, prop, endpoint, argument and return type. Give each a row with where it lives, the Payload or OpenCode v2 code it copies as `path:line`, and the existing option that does a similar job. The owner reviews this table, not the diff, so leave nothing out; write `None.` when nothing public changes. A row with no precedent, a row that overlaps an existing option, and a row that lives at a level its precedent doesn't use (for example a root hook where Payload has collection hooks) each need an [API card](#api-cards).
- When the issue has a design image (a mock, a prototype screenshot), the image is the spec and the words only describe it. Add `## Design cases`: one row per case in the image, with the image's caption copied word for word, where that case happens in the real app (the view, collection or fixture), and what each part of the screen shows. A case that can't happen as drawn in the real app, or whose caption has a condition the app never meets (for example "no list behind it" for a panel that always opens over a list), is a card, not a guess. A case with no way to reach it in the app yet gets a test fixture, named in the row.
- A card is for a choice only the owner can make. Facts are research: "which modes exist?" is not a card.
- Write each card so the owner can answer without asking what it means: a concrete situation and public-API code.
- Run `pnpm check ticket-docs <n>` before returning.

## Template

```markdown
# Ticket <n> — <title>

Status: Draft | Approved (<date>)

## Brief

<At most 100 plain words: what changes for the user, what the owner chooses, the main risk.>

## Problem

<Who is affected, what happens today, why it matters. Link the research.>

## Rulings

- DR-<nnn> "<quote>" → <rule>. [source](link)

## Requirements

1. <Testable requirement.>

## Core changes

<"None." or one bullet per core change: the change, its generic seam, and the existing hook, collection hook, access function or export that was ruled out.>

## Following <Payload | OpenCode v2 | Claude for Chrome>

The owner can veto any of these.

- <What FrogBot does the same way> (`~/code/<repo>/path:line`).

## Public API

<"None." or one row per new or changed public piece.>

| Name     | Kind                                               | Where it lives         | Precedent                                                               | Overlaps                                    |
| -------- | -------------------------------------------------- | ---------------------- | ----------------------------------------------------------------------- | ------------------------------------------- |
| `<name>` | <config key, hook, option, prop, endpoint, return> | <config path or level> | <what> (`~/code/<repo>/path:line`), or `no equivalent`: card D<k> (API) | <existing option>: card D<k> (API), or none |

## Out of scope

- <Item> (ticket <n>, if one owns it).

## Design cases

<Only when the issue has a design image. One row per case in the image.>

| Case | Caption, word for word | Where in the app              | Expected               |
| ---- | ---------------------- | ----------------------------- | ---------------------- |
| 1    | <caption>              | <view, collection or fixture> | <what each part shows> |

## Acceptance criteria

1. <A command or observable result that proves a requirement.>

## Decisions

<Cards, or "None.">
```

## Decision card

The fields, in this order. Card IDs are `D1`, `D2`… within the ticket.

````markdown
### <n> D1 — <plain-language question>

- **Situation.** <A person doing a real task: what they try, what happens today, why the choice is needed now.>
- **Example.**
  ```ts
  // the code the developer writes under each option, side by side, labelled A, B…
  ```
- **Precedent:** <which one> <behaviour> (`~/code/<repo>/path:line`, or a URL), or `no equivalent (searched <terms>)`. For a piece, also what Activepieces does.
- **Options.** **A.** <what the developer writes, what the end user does, benefit, cost>. **B.** <the same>.
- **Recommendation:** <option>, because <reason>, checked against the tests below.
- **Applies to:** this ticket | <`decisions.md` topic>
- Reply: `<n> D1: A` or `B`
- **Answer:**
````

`Applies to:` names a `decisions.md` topic when the answer should hold beyond this ticket; the answer then also becomes a ruling under that topic.

### When a choice is a card

A choice is a card only when the options change what a developer writes or what an end user does. Internal choices (how packages share code, a helper's name, where a file lives) are decided by the drafter and listed under Requirements or `Following …`, where the owner can veto them.

### API cards

A card about a `## Public API` row is an API card: its heading reads `### <n> D1 (API) — <question>`. It asks one thing: is this the right piece, in the right place, with the right shape? Its Example shows the config a developer writes, and its Options include "don't add it" whenever an existing option could do the job.

An API card never takes its recommendation by default. The plan waits for the owner's own answer on it, however the stage was started ([From plan to build](cloud.md#from-plan-to-build)). An API shape that reaches a PR without an answer costs a rewrite, and the owner reads a ten-line table faster than the diff.

### Choosing the recommendation

The goal is the simplest DX: no magic, and no chores. Weigh the options in this order:

1. **Precedent.** Do what Payload, OpenCode v2 or Activepieces do, unless the card says why FrogBot differs.
2. **Least code for the common case.** Count the lines the developer writes for the usual use.
3. **Nothing hidden.** Behaviour the developer didn't ask for, and can't see in their config, is a cost.
4. **No chores.** Boilerplate repeated per collection, agent or tool is a cost.
5. **Reversible.** Prefer the option that can be added to later without breaking anyone.

## Asking the owner

The coordinator runs `pnpm ticket decisions` to list what is waiting (parked tickets are left out), then asks in chat, one message grouped by ticket:

- the spec's Brief;
- each open card as a one-line question, then one line per option saying what the developer writes and what the end user does, with "(recommended)" on the recommended option, and what the precedent does. When the options change code, add the card's short side-by-side example. No paths or citations;
- last, "Anything to change, or good to go?" That one reply is the approval: there is no second place to answer.

```text
329: honest tool results
Sidekick sometimes says a step failed when it worked, so the model repeats it. After this, "OK" and "failed" are true.
- D1, when a page swaps the text box right after typing:
  - A (recommended): find the new box and check the text is in it. "OK" then really means the text went in.
  - B: don't check, like OpenCode v2 and Claude for Chrome. Simpler, but "OK" is a guess.
Anything to change, or good to go?
```

When the owner asks for more ("more on 329 D1"), give the full card, then the evidence it cites.

The owner answers in their own words. The coordinator records the reply, the owner's words after the colon unchanged (DR-007):

```sh
pnpm ticket decisions <<'EOF'
329 D1: B, like Claude for Chrome
329 approve
EOF
```

| Line                        | When                                                | Writes                                                                             |
| --------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `<n> D<k>: <owner's words>` | an answer; indent any further lines                 | the card's `Answer:`, and a `decisions.md` ruling when `Applies to:` names a topic |
| `<n> note: <owner's words>` | the owner asks for a change instead of saying go    | the spec's Owner notes; it stays Draft for the drafter to revise                   |
| `<n> approve`               | the owner says good to go                           | `Status: Approved (<date>)`; refused while a card has no answer                    |
| `go <batch>`                | the owner says Go for a batch whose plans all exist | `Status: Go (<date>)` on each plan                                                 |

One bad line refuses the whole reply and writes nothing. When it isn't clear what the owner chose, ask again rather than guess.
