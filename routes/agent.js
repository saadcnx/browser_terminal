'use strict';

const express = require('express');
const archiver = require('archiver');
const path = require('path');

const router = express.Router();

router.get('/download', (req, res) => {
  const agentDir = path.join(__dirname, '..', 'agent');
  res.attachment('webterm-agent.zip');
  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.on('error', (err) => {
    console.error('Archive error:', err);
    res.status(500).send({ error: err.message });
  });
  archive.pipe(res);
  archive.directory(agentDir, false, (entry) => {
    if (entry.name.includes('node_modules') || entry.name.includes('.git')) return false;
    if (entry.name === 'config.json' || entry.name === 'known_hosts.json') return false;
    return entry;
  });
  archive.append(JSON.stringify({
    port: 9000,
    agentToken: "PASTE_YOUR_TOKEN_HERE",
    allowedLanCidr: ["192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12"],
    hostKeyPolicy: "tofu",
    maxConnectAttempts: 5
  }, null, 2), { name: 'config.json' });
  archive.finalize();
});

module.exports = router;