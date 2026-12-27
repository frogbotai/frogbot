import type { FrogBotRequest } from 'frogbot';
import type { VM } from 'frogbot/vm';

const CHATS = 'chats';

/** The VM of a chat, when the person asking may use it. */
export async function vmOf(
  req: FrogBotRequest,
  chatId: string,
): Promise<VM | undefined> {
  const { docs } = await req.frogbot.vm.find({
    req,
    overrideAccess: false,
    contextRef: { collection: CHATS, id: chatId },
    limit: 1,
  });

  return docs[0];
}

/** Runs a command in a VM to its end and returns what it printed. */
export async function run(
  req: FrogBotRequest,
  id: string,
  command: string,
): Promise<string> {
  const decoder = new TextDecoder();
  let printed = '';

  for await (const event of req.frogbot.vm.exec.run({
    req,
    overrideAccess: false,
    id,
    command,
  })) {
    if (event.type === 'output' && event.stream === 'stdout') {
      printed += decoder.decode(event.data, { stream: true });
    }

    if (event.type === 'exit' && event.code !== 0) {
      throw new Error(`'${command}' failed.`);
    }
  }

  return printed;
}
