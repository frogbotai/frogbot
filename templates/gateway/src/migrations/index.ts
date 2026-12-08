import * as migration_20261201_151816_initial from './20261201_151816_initial';
import * as migration_20261204_160654_chat_parent_and_kind from './20261204_160654_chat_parent_and_kind';
import * as migration_20261208_095100_chat_instructions_and_message_context from './20261208_095100_chat_instructions_and_message_context';
import * as migration_20261208_095126_stop_requested_at from './20261208_095126_stop_requested_at';
import * as migration_20261208_112026_reply_log_and_client_nonce from './20261208_112026_reply_log_and_client_nonce';

export const migrations = [
  {
    up: migration_20261201_151816_initial.up,
    down: migration_20261201_151816_initial.down,
    name: '20261201_151816_initial',
  },
  {
    up: migration_20261204_160654_chat_parent_and_kind.up,
    down: migration_20261204_160654_chat_parent_and_kind.down,
    name: '20261204_160654_chat_parent_and_kind',
  },
  {
    up: migration_20261208_095100_chat_instructions_and_message_context.up,
    down: migration_20261208_095100_chat_instructions_and_message_context.down,
    name: '20261208_095100_chat_instructions_and_message_context',
  },
  {
    up: migration_20261208_095126_stop_requested_at.up,
    down: migration_20261208_095126_stop_requested_at.down,
    name: '20261208_095126_stop_requested_at',
  },
  {
    up: migration_20261208_112026_reply_log_and_client_nonce.up,
    down: migration_20261208_112026_reply_log_and_client_nonce.down,
    name: '20261208_112026_reply_log_and_client_nonce',
  },
];
