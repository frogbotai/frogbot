# @frogbotai/plugin-chat-modes

Plan, build and auto modes for the FrogBot chat composer, built only on tool and turn hooks.

```ts
import { chatModesPlugin } from '@frogbotai/plugin-chat-modes';
import { buildConfig } from 'frogbot';

export default buildConfig({
  // ...
  plugins: [chatModesPlugin({ planTools: ['search'] })],
});
```

- **Plan** denies every tool but `planTools` and asks the agent for a plan, which the person approves through `approve_plan` to switch to Build.
- **Build** leaves tools as they are.
- **Auto** allows every call that would ask, but never one marked `approval: 'required'`.

See the [docs](https://docs.frogbot.ai/plugins/chat-modes).
