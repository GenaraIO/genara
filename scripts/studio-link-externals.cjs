// Recreates the links the Next standalone build keeps under .next/node_modules: Turbopack requires each external
// package under a hashed alias, and npm never packs a node_modules folder. Runs at install and at every start.
const { existsSync, mkdirSync, readFileSync, symlinkSync } = require('node:fs');
const path = require('node:path');

// The package folder by name, the way node walks node_modules upward; require.resolve would stop at an "exports" map.
function findPackageDir(from, name) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (path.dirname(dir) === dir) throw new Error(`@genara-io/studio: the package ${name} is not installed`);
  }
}

function linkExternals(studioDir) {
  const manifest = path.join(studioDir, '.next', 'externals.json');
  if (!existsSync(manifest)) return;
  for (const { alias, package: name } of JSON.parse(readFileSync(manifest, 'utf8'))) {
    const link = path.join(studioDir, '.next', 'node_modules', alias);
    if (existsSync(link)) continue;
    const target = findPackageDir(studioDir, name);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
  }
}

module.exports = { linkExternals };
if (require.main === module) linkExternals(path.resolve(__dirname, '..'));
