import * as migration_20261201_151816_initial from './20261201_151816_initial';
import * as migration_20261204_160654_chat_parent_and_kind from './20261204_160654_chat_parent_and_kind';
import * as migration_20261208_081716_chat_text_context_and_instructions from './20261208_081716_chat_text_context_and_instructions';
import * as migration_20261212_065636_row_ids from './20261212_065636_row_ids';
import * as migration_20261214_080700_usage_logs_client_user_id from './20261214_080700_usage_logs_client_user_id';
import * as migration_20261214_080733_bedrock_glm_5_4 from './20261214_080733_bedrock_glm_5_4';
import * as migration_20261219_165000_stop_requested_at from './20261219_165000_stop_requested_at';
import * as migration_20261219_165854_reply_log_and_client_nonce from './20261219_165854_reply_log_and_client_nonce';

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
    up: migration_20261208_081716_chat_text_context_and_instructions.up,
    down: migration_20261208_081716_chat_text_context_and_instructions.down,
    name: '20261208_081716_chat_text_context_and_instructions',
  },
  {
    up: migration_20261212_065636_row_ids.up,
    down: migration_20261212_065636_row_ids.down,
    name: '20261212_065636_row_ids',
  },
  {
    up: migration_20261214_080700_usage_logs_client_user_id.up,
    down: migration_20261214_080700_usage_logs_client_user_id.down,
    name: '20261214_080700_usage_logs_client_user_id',
  },
  {
    up: migration_20261214_080733_bedrock_glm_5_4.up,
    down: migration_20261214_080733_bedrock_glm_5_4.down,
    name: '20261214_080733_bedrock_glm_5_4',
  },
  {
    up: migration_20261219_165000_stop_requested_at.up,
    down: migration_20261219_165000_stop_requested_at.down,
    name: '20261219_165000_stop_requested_at',
  },
  {
    up: migration_20261219_165854_reply_log_and_client_nonce.up,
    down: migration_20261219_165854_reply_log_and_client_nonce.down,
    name: '20261219_165854_reply_log_and_client_nonce',
  },
];
