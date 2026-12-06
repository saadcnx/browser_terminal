'use strict';

const fs = require('fs');
const path = require('path');

const FILES = ['config.json', 'known_hosts.json'];

function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const outDir = path.join(__dirname, 'backups');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `agent-backup-${stamp}.json`);

  const bundle = {};
  for (const name of FILES) {
    const full = path.join(__dirname, name);
    if (!fs.existsSync(full)) continue;
    bundle[name] = fs.readFileSync(full, 'utf8');
  }
  if (!Object.keys(bundle).length) {
    console.error('nothing to back up (config.json and known_hosts.json missing)');
    process.exit(1);
  }
  fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2), { mode: 0o600 });
  console.log(`backup written: ${outPath} (${Object.keys(bundle).length} file(s))`);
  console.log('restore: stop agent, copy keys back into agent/ as files, restart');
}

main();