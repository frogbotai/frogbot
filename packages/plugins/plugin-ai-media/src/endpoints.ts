import { type Endpoint, frogbotError, type FrogBotRequest } from 'frogbot';

import { cancelVideoJob, readVideoJob } from './job.js';

function jobID(req: FrogBotRequest): string {
  if (!req.user) throw frogbotError('auth.unauthenticated', 'Sign in to read a video job.');
  const id = req.routeParams?.id;

  if (typeof id !== 'string' || !id) {
    throw frogbotError('request.invalid', 'The job id is missing.');
  }

  return id;
}

async function answer(run: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await run());
  } catch (error) {
    if ((error as { status?: unknown }).status) throw error;

    throw frogbotError('doc.not-found', error instanceof Error ? error.message : String(error));
  }
}

/**
 * `GET /api/ai-media/videos/:id` reads a video job, and `POST .../cancel` cancels it, as the
 * signed-in person: the card's way to show progress and Cancel without the jobs collection.
 */
export const videoEndpoints: Endpoint[] = [
  {
    path: '/ai-media/videos/:id',
    method: 'get',
    handler: (req) => answer(() => readVideoJob(req, jobID(req), false)),
  },
  {
    path: '/ai-media/videos/:id/cancel',
    method: 'post',
    handler: (req) => answer(() => cancelVideoJob(req, jobID(req), false)),
  },
];
