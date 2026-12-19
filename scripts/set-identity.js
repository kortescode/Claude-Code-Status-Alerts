// Sets your GitHub user and VS Code publisher id everywhere in the repository.
// Usage: node scripts/set-identity.js --github <user> --publisher <publisher-id>
// Safe to run again: identity.json remembers the current values.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const idFile = path.join(root, 'identity.json');
const current = JSON.parse(fs.readFileSync(idFile, 'utf8'));
const next = { github: arg('github') ?? current.github, publisher: arg('publisher') ?? current.publisher };

if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(next.github)) {
  console.error(`Invalid GitHub user: ${next.github}`);
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9-]*$/i.test(next.publisher)) {
  console.error(`Invalid publisher id: ${next.publisher}`);
  process.exit(1);
}

const files = [
  'README.md',
  'PRIVACY.md',
  'CLAUDE.md',
  'extension/README.md',
  'extension/package.json',
  'extension/src/extension.ts',
  'plugin/README.md',
  'plugin/.claude-plugin/plugin.json',
  'docs/images/README.md',
  'extension/src/test/state.test.ts',
];
const pairs = [
  [`github.com/${current.github}/Claude-Code-Status-Alerts`, `github.com/${next.github}/Claude-Code-Status-Alerts`],
  [`marketplace add ${current.github}/Claude-Code-Status-Alerts`, `marketplace add ${next.github}/Claude-Code-Status-Alerts`],
  [`githubusercontent.com/${current.github}/Claude-Code-Status-Alerts`, `githubusercontent.com/${next.github}/Claude-Code-Status-Alerts`],
  [`status-alerts@${current.github.toLowerCase()}`, `status-alerts@${next.github.toLowerCase()}`],
  [`itemName=${current.publisher}.claude-code-status-alerts`, `itemName=${next.publisher}.claude-code-status-alerts`],
  [`open-vsx.org/extension/${current.publisher}/claude-code-status-alerts`, `open-vsx.org/extension/${next.publisher}/claude-code-status-alerts`],
];

let changes = 0;
for (const rel of files) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) continue;
  let text = fs.readFileSync(file, 'utf8');
  const before = text;
  for (const [from, to] of pairs) text = text.split(from).join(to);
  if (rel === 'extension/package.json') {
    const pkg = JSON.parse(text);
    pkg.publisher = next.publisher;
    text = JSON.stringify(pkg, null, 2) + '\n';
  }
  if (text !== before || rel === 'extension/package.json') {
    fs.writeFileSync(file, text);
    changes++;
    console.log(`updated ${rel}`);
  }
}
const marketFile = path.join(root, '.claude-plugin', 'marketplace.json');
const market = JSON.parse(fs.readFileSync(marketFile, 'utf8'));
market.name = next.github.toLowerCase();
fs.writeFileSync(marketFile, JSON.stringify(market, null, 2) + '\n');
fs.writeFileSync(idFile, JSON.stringify(next, null, 2) + '\n');
console.log(`GitHub: ${next.github}, publisher: ${next.publisher} (${changes} files changed)`);
