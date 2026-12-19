// Writes plugin/hooks/hooks.json from the same definitions the extension installs.
// Run after compiling the extension: node scripts/build-plugin.js
const fs = require('fs');
const path = require('path');
const { buildHooks } = require('../extension/out/hooks');

const root = path.join(__dirname, '..');
const version = require('../extension/package.json').version;

fs.writeFileSync(
  path.join(root, 'plugin', 'hooks', 'hooks.json'),
  JSON.stringify({ description: 'Status & Alerts: sends Claude Code events to the VS Code extension', hooks: buildHooks() }, null, 2) + '\n',
);

const pluginJson = path.join(root, 'plugin', '.claude-plugin', 'plugin.json');
const plugin = JSON.parse(fs.readFileSync(pluginJson, 'utf8'));
plugin.version = version;
fs.writeFileSync(pluginJson, JSON.stringify(plugin, null, 2) + '\n');

const marketJson = path.join(root, '.claude-plugin', 'marketplace.json');
const market = JSON.parse(fs.readFileSync(marketJson, 'utf8'));
market.plugins.forEach((p) => (p.version = version));
fs.writeFileSync(marketJson, JSON.stringify(market, null, 2) + '\n');

console.log(`hooks.json written, version ${version}`);
