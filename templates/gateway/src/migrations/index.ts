import * as migration_20261201_151816_initial from './20261201_151816_initial';
import * as migration_20261204_160654_chat_parent_and_kind from './20261204_160654_chat_parent_and_kind';
import * as migration_20261208_081716_chat_text_context_and_instructions from './20261208_081716_chat_text_context_and_instructions';
import * as migration_20261212_065636_row_ids from './20261212_065636_row_ids';
import * as migration_20261214_080700_usage_logs_client_user_id from './20261214_080700_usage_logs_client_user_id';
import * as migration_20261214_080733_bedrock_glm_5_4 from './20261214_080733_bedrock_glm_5_4';
import * as migration_20261218_170000_usage_logs_audio_seconds from './20261218_170000_usage_logs_audio_seconds';
import * as migration_20261225_065928_waitpoint_dispatch from './20261225_065928_waitpoint_dispatch';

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
    up: migration_20261218_170000_usage_logs_audio_seconds.up,
    down: migration_20261218_170000_usage_logs_audio_seconds.down,
    name: '20261218_170000_usage_logs_audio_seconds',
  },
  {
    up: migration_20261225_065928_waitpoint_dispatch.up,
    down: migration_20261225_065928_waitpoint_dispatch.down,
    name: '20261225_065928_waitpoint_dispatch',
  },
];
