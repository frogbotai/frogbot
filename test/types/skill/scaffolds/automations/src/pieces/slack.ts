// src/pieces/slack.ts
import { createSlack } from '@frogbotai/piece-slack';

export const slack = createSlack({ auth: { botToken: process.env.SLACK_BOT_TOKEN! } });
