#!/usr/bin/env node
const minimumNode = '24.22.3';
const [major, minor, patch] = process.versions.node.split('.').map(Number);
const [minMajor, minMinor, minPatch] = minimumNode.split('.').map(Number);

if (
  major < minMajor ||
  (major === minMajor && (minor < minMinor || (minor === minMinor && patch < minPatch)))
) {
  console.error(
    `[frogbot] error: FrogBot needs Node.js ${minimumNode} or newer, but this is Node.js ${process.versions.node}. Upgrade Node.js (in Docker, set NODE_VERSION to 24).`,
  );

  process.exit(1);
}

const { bin } = await import('./dist/cli/bin.js');
await bin();
