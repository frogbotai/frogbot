import { FigmaError } from './client.js';

const HOSTS = new Set(['figma.com', 'www.figma.com']);
const DESIGN_PATHS = new Set([
  'file',
  'design',
  'board',
  'proto',
  'slides',
  'deck',
  'make',
  'site',
]);

const KEY = /^[A-Za-z0-9]{1,128}$/;
const NODE_ID = /^[A-Za-z0-9:;_-]{1,200}$/;

/** A Figma file, and the node a link points at when it has one. */
export type FigmaTarget = { fileKey: string; nodeId?: string };

function badLink(message: string): FigmaError {
  return new FigmaError({ reason: 'bad-request', message });
}

function normalizeNodeId(value: string): string {
  const id = value.trim().replace(/(\d+)-(\d+)/g, '$1:$2');

  if (!NODE_ID.test(id)) {
    throw badLink(`"${value.slice(0, 50)}" is not a Figma node id. Use ids like 1:2 or I1:2;3:4.`);
  }

  return id;
}

/**
 * Reads a copied Figma link or a bare file key. A branch link reads the branch. A link must be
 * `https://figma.com/...` or `https://www.figma.com/...` with no credentials, to a design file.
 */
export function parseFigmaLink(value: string): FigmaTarget {
  const text = value.trim();

  if (!text) throw badLink('Give a Figma link or file key.');
  if (KEY.test(text)) return { fileKey: text };

  let url: URL;

  try {
    url = new URL(text);
  } catch {
    throw badLink(`"${text.slice(0, 100)}" is not a Figma link or file key.`);
  }

  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname.toLowerCase())) {
    throw badLink(
      'That is not a figma.com link. Copy the link from Figma, with Copy link to selection.',
    );
  }

  if (url.username || url.password) {
    throw badLink('A Figma link with a username or password is refused.');
  }

  const [kind, key, branch, branchKey] = url.pathname.split('/').filter(Boolean);

  if (!kind || !DESIGN_PATHS.has(kind) || !key || !KEY.test(key)) {
    throw badLink(
      'That Figma link is not to a file, such as a team, project or community page. Open the design and use Copy link to selection: https://www.figma.com/design/<file key>/<name>?node-id=1-2.',
    );
  }

  const fileKey = branch === 'branch' && branchKey && KEY.test(branchKey) ? branchKey : key;
  const node = url.searchParams.get('node-id');

  return node ? { fileKey, nodeId: normalizeNodeId(node) } : { fileKey };
}

/**
 * The file and node to read from a link and an optional separate node id. A node id that
 * disagrees with the link's own throws, so one frame's link never reads another.
 */
export function resolveTarget({ link, nodeId }: { link: string; nodeId?: string }): FigmaTarget {
  const target = parseFigmaLink(link);

  if (nodeId === undefined || nodeId.trim() === '') return target;

  const id = normalizeNodeId(nodeId);

  if (target.nodeId && target.nodeId !== id) {
    throw badLink(
      `The link points at node ${target.nodeId}, but nodeId is ${id}. Give one or the other.`,
    );
  }

  return { fileKey: target.fileKey, nodeId: id };
}

/**
 * The nodes to read: the given ids without repeats, or the node the link points at. Throws when
 * there is neither.
 */
export function nodeTargets({ link, nodeIds }: { link: string; nodeIds?: string[] }): {
  fileKey: string;
  ids: string[];
} {
  const target = parseFigmaLink(link);
  const ids = nodeIds
    ? [...new Set(nodeIds.map(normalizeNodeId))]
    : target.nodeId
      ? [target.nodeId]
      : [];

  if (ids.length === 0) {
    throw badLink(
      'The link has no node-id. Pass nodeIds, or use findFrame to list the frames first.',
    );
  }

  return { fileKey: target.fileKey, ids };
}
