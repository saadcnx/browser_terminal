'use strict';

const fs = require('fs');
const path = require('path');

const KNOWN_HOSTS_PATH = path.join(__dirname, 'known_hosts.json');

function loadMap() {
  if (!fs.existsSync(KNOWN_HOSTS_PATH)) return {};
  try { return JSON.parse(fs.readFileSync(KNOWN_HOSTS_PATH, 'utf8')) || {}; }
  catch (_) { return {}; }
}

function saveMap(map) {
  fs.writeFileSync(KNOWN_HOSTS_PATH, JSON.stringify(map, null, 2), { mode: 0o600 });
}

function list(map) {
  const keys = Object.keys(map);
  if (!keys.length) {
    console.log('no known hosts');
    return;
  }
  for (const key of keys) {
    const e = map[key];
    console.log(`${key}  ${e.fingerprint.slice(0, 16)}...  first=${e.firstSeen}  last=${e.lastSeen}`);
  }
}

const arg = process.argv[2];
if (!arg) {
  console.log('usage: node forget-host.js <host:port> | --list | --all');
  list(loadMap());
  process.exit(0);
}
if (arg === '--list') {
  list(loadMap());
  process.exit(0);
}
if (arg === '--all') {
  saveMap({});
  console.log('cleared all known hosts');
  process.exit(0);
}
const key = arg.includes(':') ? arg : `${arg}:22`;
const map = loadMap();
if (!map[key]) {
  console.log(`not found: ${key}`);
  process.exit(1);
}
delete map[key];
saveMap(map);
console.log(`removed: ${key}`);