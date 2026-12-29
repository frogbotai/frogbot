import type { AgentErrorCode, TurnErrorCode } from '@frogbotai/protocol';

import { aiErrors, memoryErrors, searchErrors, vmErrors } from './catalogFeatures.js';
import { connectionErrors, runtimeErrors } from './catalogRuntime.js';
import { defineErrors, type ErrorDefinition } from './FrogBotError.js';

const requestErrors = {
  internal: {
    status: 500,
    title: 'Something went wrong.',
    hint: 'Retry once. If it fails again, look up this request id in the server log.',
    docs: '/rest-api/overview#errors',
    causes: [
      'A hook, access function or endpoint threw an unexpected error.',
      'A database or network call failed.',
    ],
    fix: [
      'Retry once.',
      'If it fails again, find the `requestId` in the server log to see the real error.',
      'In development, turn on `debug` to get the message in the response.',
    ],
  },
  'request.invalid': {
    status: 400,
    title: 'The request is invalid.',
    hint: 'Fix the fields named in `errors`, then send the request again.',
    exit: 2,
    docs: '/rest-api/overview#errors',
    causes: [
      'A required field is missing or empty.',
      "A value has the wrong type, or fails the field's `validate`.",
    ],
    fix: [
      'Read each `{ path, message }` in `errors[0].data.errors`.',
      'Fix those fields, then send the same request again.',
    ],
  },
  'request.invalid-json': {
    status: 400,
    title: "The body isn't valid JSON.",
    hint: 'Send a JSON body with `Content-Type: application/json`.',
    exit: 2,
    docs: '/rest-api/overview#errors',
    causes: [
      'The body has a syntax error, such as a trailing comma or single quotes.',
      'The body was sent as form data or plain text.',
      "There is no body, or it's JSON but not an object, such as an array.",
    ],
    fix: ['Send `JSON.stringify(body)` with `Content-Type: application/json`.'],
  },
  'request.invalid-query': {
    status: 400,
    title: 'The query is invalid.',
    hint: "Check the query's field names, operators and values against the collection.",
    exit: 2,
    docs: '/queries/overview',
  },
  'request.unsupported-media-type': {
    status: 415,
    title: "This endpoint doesn't take that content type.",
    hint: 'Send `application/json`, or the form type the endpoint documents.',
    exit: 2,
    docs: '/rest-api/overview#errors',
  },
  'request.rejected': {
    status: 400,
    title: 'The request was rejected.',
    hint: '`detail` says why. Change the request to match, then retry.',
    exit: 2,
    docs: '/rest-api/overview#errors',
  },
} satisfies Record<string, ErrorDefinition>;

const authErrors = {
  'auth.unauthenticated': {
    status: 401,
    title: 'Sign-in required.',
    hint: 'Sign in, or send an API key in the Authorization header, then retry.',
    exit: 3,
    docs: '/authentication/overview',
    causes: [
      'No session cookie, JWT or API key was sent.',
      'The session expired.',
      'The API key is unknown, for example mistyped. A revoked or expired key answers `api-keys.refused` instead.',
    ],
    fix: [
      'Send `Authorization: Bearer <api key>`, or sign in and send the session cookie.',
      'Retry the same request.',
    ],
  },
  'auth.forbidden': {
    status: 403,
    title: 'Not allowed.',
    hint: "The collection's access rules don't allow this for this user. Use an account or API key that has access.",
    docs: '/access-control/overview',
    causes: [
      "The collection's or field's `access` function returned false for this user.",
      'The request runs as a different user or role than intended.',
    ],
    fix: [
      'Check who the request runs as with `GET /api/<auth collection>/me`.',
      'Use an account or API key the access rule allows, or change the rule.',
    ],
  },
  'auth.invalid-credentials': {
    status: 401,
    title: 'The email or password is wrong.',
    hint: 'Check the email and password, or reset the password.',
    exit: 3,
    docs: '/authentication/operations#login',
  },
  'auth.locked': {
    status: 401,
    title: 'This account is locked.',
    hint: 'Wait for the lock to expire after too many failed sign-ins, or ask an admin to unlock it.',
    exit: 3,
    docs: '/authentication/operations#unlock',
  },
  'auth.local-user': {
    status: 404,
    title: 'No user to sign in as on this computer.',
    hint: "`admin.autoLogin` names a user that doesn't exist. Create it with `frogbot users create <email>`, name another user, or remove `admin.autoLogin`.",
    docs: '/authentication/overview#auto-login',
  },
  'auth.unverified-email': {
    status: 403,
    title: "This account's email isn't verified.",
    hint: "Open the verification link sent to the account's email, then sign in.",
    exit: 3,
    docs: '/authentication/operations#verify-by-email',
  },
} satisfies Record<string, ErrorDefinition>;

const docErrors = {
  'route.not-found': {
    status: 404,
    title: 'No API route matches this path.',
    hint: 'Check the method and path against the REST API docs, such as `GET /api/<collection>`.',
    docs: '/rest-api/overview',
    causes: [
      'The collection slug or path is misspelled.',
      'The method is wrong, such as `GET` on a `POST` endpoint.',
      "The plugin that adds the endpoint isn't installed.",
    ],
    fix: ["Compare the method and path with the REST API docs or the plugin's docs."],
  },
  'doc.not-found': {
    status: 404,
    title: 'Not found.',
    hint: 'Check the collection slug and the ID, and that this user can read the document.',
    docs: '/rest-api/overview#collections',
    causes: [
      'No document in this collection has the ID.',
      "The document exists, but this user's read access hides it.",
    ],
    fix: [
      'List the collection to find the right ID.',
      "Check the collection's read access for this user.",
    ],
  },
  'doc.locked': {
    status: 423,
    title: 'Someone else is editing this document.',
    hint: 'Wait until the other editor finishes or their lock expires, then retry.',
    retryable: true,
    docs: '/rest-api/overview#collections',
  },
  'upload.missing-file': {
    status: 400,
    title: 'No file was sent.',
    hint: 'Send the file as the `file` field of a multipart form.',
    exit: 2,
    docs: '/upload/overview',
  },
  'upload.failed': {
    status: 400,
    title: "The file couldn't be uploaded.",
    hint: "Check the file's type and size against the upload collection's settings.",
    docs: '/upload/overview',
  },
  'upload.unreadable': {
    status: 500,
    title: "The file couldn't be read.",
    hint: "Check the storage adapter's settings and credentials in the server log.",
    docs: '/upload/overview',
  },
  'upload.file-missing': {
    status: 404,
    title: "The file isn't on disk.",
    hint: "Move the files into the collection's `upload.staticDir`, or set `upload.staticDir` to the folder that holds them.",
    docs: '/upload/overview#collection-upload-options',
  },
  'upload.delete-failed': {
    status: 500,
    title: "The file couldn't be deleted.",
    hint: "Check the storage adapter's settings and credentials in the server log.",
    docs: '/upload/overview',
  },
} satisfies Record<string, ErrorDefinition>;

const agentErrors = {
  'agent.not-found': {
    status: 404,
    title: 'Agent not found.',
    hint: 'List agents with `GET /api/agents`, then use one of their slugs.',
    docs: '/agents/overview#invoke-over-http',
    causes: ['The slug is misspelled.', "The agent isn't in this app's config."],
    fix: ['List agents with `GET /api/agents`, then use a slug from the list.'],
  },
  'agent.access-denied': {
    status: 403,
    title: 'This user may not use this agent.',
    hint: "The agent's `access` function refused this user. Use an account it allows.",
    docs: '/agents/overview#invoke-over-http',
  },
  'agent.access-error': {
    status: 500,
    title: "The agent's access check failed.",
    hint: "Fix the agent's `access` function: it threw instead of returning true or false.",
    docs: '/agents/overview#invoke-over-http',
  },
  'agent.model-not-allowed': {
    status: 403,
    title: "This model isn't allowed here.",
    hint: 'Leave `model` unset, or pick one of the allowed models `detail` lists.',
    docs: '/agents/overview#invoke-over-http',
  },
  'agent.no-model-available': {
    status: 403,
    title: 'No model on this agent is allowed for this user.',
    hint: "Allow one of the agent's models for this user in the app's AI access rules.",
    docs: '/agents/overview#invoke-over-http',
  },
  'agent.reasoning-unavailable': {
    status: 400,
    title: "This reasoning option isn't available for the model.",
    hint: 'Leave `reasoning` unset, or pick one of the options `detail` lists.',
    docs: '/agents/overview#invoke-over-http',
  },
  'agent.subagent-only': {
    status: 403,
    title: 'This agent only answers other agents.',
    hint: "Chat with an agent `GET /api/agents` lists. This one is `mode: 'subagent'`.",
    docs: '/agents/overview#set-a-mode',
  },
} satisfies Record<Exclude<AgentErrorCode, 'auth.unauthenticated'>, ErrorDefinition>;

const chatErrors = {
  'chat.attachments-off': {
    status: 400,
    title: 'Chat attachments need chat persistence.',
    hint: 'Turn on `chat` in the config, or send the message without files.',
    docs: '/chat/overview#chat-assets',
  },
  'chat.file-not-found': {
    status: 404,
    title: 'File not found.',
    hint: "Upload the file to the chat's assets collection, then reference its ID.",
    docs: '/chat/overview#chat-assets',
  },
  'chat.file-forbidden': {
    status: 403,
    title: "This user can't read the file.",
    hint: 'Reference a file this user uploaded or may read.',
    docs: '/chat/overview#chat-assets',
  },
  'chat.file-unavailable': {
    status: 404,
    title: "The file's contents couldn't be read.",
    hint: 'Upload the file again.',
    docs: '/chat/overview#chat-assets',
  },
  'chat.file-too-large': {
    status: 413,
    title: 'The file is larger than this action accepts.',
    hint: 'Use a smaller file, or raise `maxBytes` where the action reads it.',
    docs: '/pieces/overview#file-input',
  },
} satisfies Record<string, ErrorDefinition>;

const artifactErrors = {
  'artifact.version-conflict': {
    status: 409,
    title: 'The artifact changed since it was read.',
    hint: 'Read `latestContent` and `currentRevision` from `data`, merge your change into it, and save again with that revision.',
    docs: '/chat/artifacts#revisions',
  },
  'artifact.not-found': {
    status: 404,
    title: 'Artifact not found in this chat.',
    hint: 'Use an artifact ID from this chat, or create one with `artifact_create`.',
    docs: '/chat/artifacts#tools',
  },
} satisfies Record<string, ErrorDefinition>;

const turnErrors = {
  'turn.already-settled': {
    status: 409,
    title: 'This tool call is already settled.',
    hint: 'Read `GET /api/agents/<slug>/chats/<chatId>/pending` and settle only the calls still listed.',
    docs: '/chat/questions#answer-over-http',
  },
  'turn.call-not-found': {
    status: 404,
    title: 'Tool call not found.',
    hint: 'Read `GET /api/agents/<slug>/chats/<chatId>/pending` for the current tool call IDs.',
    docs: '/chat/questions#answer-over-http',
  },
  'turn.channel-chat': {
    status: 409,
    title: 'This chat belongs to a channel.',
    hint: 'Reply in the channel the chat came from, such as Slack or Teams.',
    docs: '/chat/overview#who-can-write-a-chat',
  },
  'turn.compaction-failed': {
    status: 502,
    title: "The chat couldn't be compacted.",
    hint: 'Retry, or pick another model for compaction.',
    retryable: true,
    docs: '/chat/turns#compaction',
  },
  'turn.forbidden': {
    status: 403,
    title: "This user can't change this message.",
    hint: 'Only the person who wrote a queued message can edit or remove it.',
    docs: '/chat/questions#answer-over-http',
  },
  'turn.invalid-output': {
    status: 400,
    title: "The tool output doesn't match the tool.",
    hint: "Send an output that matches the tool's output schema.",
    docs: '/chat/questions#answer-over-http',
  },
  'turn.not-awaiting': {
    status: 409,
    title: "This chat isn't waiting for input.",
    hint: 'Send a new message instead of settling a call.',
    docs: '/chat/questions#answer-over-http',
  },
  'turn.actor-not-found': {
    status: 404,
    title: 'The user this turn runs as no longer exists.',
    hint: 'Send the message again as an existing user.',
    docs: '/chat/turns#run-turns-as-jobs',
  },
  'turn.context-not-serializable': {
    status: 500,
    title: "The server can't run this turn as a job.",
    hint: "Server code put a value in `req.context` that JSON can't carry, and job turns save it as JSON. Keep only JSON values in it, or turn off `turn.job` for this agent.",
    docs: '/chat/turns#run-turns-as-jobs',
  },
  'turn.not-found': {
    status: 404,
    title: 'Chat or message not found.',
    hint: 'Check the chat ID and message ID, and that the chat belongs to this agent.',
    docs: '/chat/turns',
  },
  'turn.not-queued': {
    status: 409,
    title: 'This message is no longer queued.',
    hint: 'It has already been sent. Send a new message instead.',
    docs: '/chat/turns#edit-or-remove-a-queued-message',
  },
  'turn.not-running': {
    status: 409,
    title: 'That turn is no longer running.',
    hint: 'It already ended, or another turn replaced it. `data.currentTurnId` names the turn running now, if any.',
    docs: '/chat/turns#stop-a-turn',
  },
  'turn.running-elsewhere': {
    status: 409,
    title: 'The turn runs on another server.',
    hint: "Read the reply from the chat's stream, `GET /api/agents/<slug>/chats/<chatId>/stream`.",
    docs: '/chat/turns#run-turns-as-jobs',
  },
  'turn.not-started': {
    status: 503,
    title: "The turn's job could not start on this server.",
    hint: 'The server may be shutting down. Send the message again.',
    retryable: true,
    docs: '/chat/turns#run-turns-as-jobs',
  },
  'turn.resume-limit': {
    status: 500,
    title: 'This turn was interrupted repeatedly and will not be resumed automatically.',
    hint: 'Its server went away more than 10 times mid-turn. Check why the server restarts, then send the message again.',
    docs: '/chat/turns#resume',
  },
  'turn.nothing-to-compact': {
    status: 409,
    title: 'There is nothing to compact yet.',
    hint: 'Compact again after the chat has more messages.',
    docs: '/chat/turns#compaction',
  },
  'turn.pending-calls': {
    status: 409,
    title: 'Tool calls are waiting for input.',
    hint: 'Settle the calls listed by `GET /api/agents/<slug>/chats/<chatId>/pending` first.',
    docs: '/chat/questions#answer-over-http',
  },
  'turn.selection-unavailable': {
    status: 409,
    title: 'The chosen model or reasoning option is unavailable.',
    hint: "Pick a model or reasoning option from the agent's manifest at `GET /api/agents`.",
    docs: '/agents/overview#run-options',
  },
  'turn.timed-out': {
    status: 504,
    title: 'The turn stopped after a period of silence.',
    hint: "Raise the agent's `turn.idleTimeoutMs` or `turn.toolIdleTimeoutMs`, or have a slow tool call `ctx.heartbeat()`.",
    docs: '/chat/turns#timeouts',
  },
  'turn.in-progress': {
    status: 409,
    title: 'A reply is already being written in this chat.',
    hint: "Wait for it to finish, or send with `delivery: 'queue'`.",
    retryable: true,
    docs: '/chat/questions#answer-over-http',
  },
  'turn.write-conflict': {
    status: 409,
    title: 'The chat changed while saving.',
    hint: 'Retry the request.',
    retryable: true,
    docs: '/chat/questions#answer-over-http',
  },
} satisfies Record<TurnErrorCode, ErrorDefinition>;

/**
 * Raises one of core's error codes: `throw frogbotError('memory.scope-full', { detail })`. Every
 * code is listed at https://docs.frogbot.ai/errors.
 */
export const frogbotError = defineErrors({
  ...requestErrors,
  ...authErrors,
  ...docErrors,
  ...agentErrors,
  ...chatErrors,
  ...artifactErrors,
  ...turnErrors,
  ...aiErrors,
  ...memoryErrors,
  ...searchErrors,
  ...vmErrors,
  ...connectionErrors,
  ...runtimeErrors,
});

/** Every error code core raises. */
export type FrogBotErrorCode = Parameters<typeof frogbotError>[0];

/** The codes a memory adapter throws, such as `memory.not-found`. */
export type MemoryErrorCode = Extract<FrogBotErrorCode, `memory.${string}`>;

/** The codes a VM adapter throws, such as `vm.not-found`. */
export type VMErrorCode = Extract<FrogBotErrorCode, `vm.${string}`>;
