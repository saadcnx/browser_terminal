'use strict';

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, 'config.json');
const KNOWN_HOSTS_PATH = path.join(__dirname, 'known_hosts.json');

const arg = process.argv[2];

if (arg === '--known-hosts') {
  if (fs.existsSync(KNOWN_HOSTS_PATH)) fs.unlinkSync(KNOWN_HOSTS_PATH);
  console.log('cleared known_hosts.json');
  process.exit(0);
}

if (arg === '--rotate-token') {
  if (!fs.existsSync(CONFIG_PATH)) { console.error('config.json missing'); process.exit(1); }
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  const next = crypto.randomBytes(24).toString('hex');
  cfg.agentToken = next;
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  console.log(`new agentToken: ${next}`);
  console.log('update the browser token (sidebar 🔑) and restart the agent');
  process.exit(0);
}

console.log('usage: node reset.js --known-hosts | --rotate-token');