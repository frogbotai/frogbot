# FrogBot Example: Slides

A slide deck the agent and the person edit together in the chat's side panel. It shows how to add your own artifact kind on FrogBot's public API: a plain kind object and one client component.

For a full slide editor, install the [Slides plugin](https://docs.frogbot.ai/plugins/slides) instead.

## Quick Start

```bash
pnpm install
cp .env.example .env
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000), create the first user, then ask the agent in Chat for "a five-slide deck on our launch plan". The deck streams into the panel; edit any slide there, and the agent sees your edits on its next turn.

## How It Works

- [`src/slides/kind.ts`](./src/slides/kind.ts) is the kind: its slug, the zod schema every write is checked against, the agent's instructions, and `toModel`, which turns the deck into the text the agent reads.
- [`src/slides/SlidesPanel.tsx`](./src/slides/SlidesPanel.tsx) is the editor. It gets the artifact view props from `@frogbotai/ui/chat/artifacts`, reads partial content while the agent streams, saves with `setContent`, shows text instead of inputs to a person who may only view the deck, adds **Present** to the panel's ••• menu with `setActions`, and tells the agent which slide is open with `setPanelContext`.
- [`src/frogbot.config.ts`](./src/frogbot.config.ts) gives the `general` agent the kind beside the built-in `document` and `page` kinds. Run `pnpm generate:importmap` after changing component paths.

Docs: [Build your own panel](https://docs.frogbot.ai/chat/build-your-own-panel).
