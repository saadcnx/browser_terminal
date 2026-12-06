'use strict';

const express = require('express');
const archiver = require('archiver');
const path = require('path');
const fs = require('fs');

const router = express.Router();

router.get('/download', (req, res) => {
  const agentDir = path.join(__dirname, '..', 'agent');
  if (!fs.existsSync(agentDir)) {
    return res.status(500).json({ error: 'Agent folder not found in container. Rebuild docker with: docker compose up -d --build' });
  }

  res.attachment('webterm-agent.zip');
  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.on('error', (err) => {
    console.error('Archive error:', err);
    res.status(500).send({ error: err.message });
  });
  archive.pipe(res);

  try {
    const files = fs.readdirSync(agentDir);
    for (const file of files) {
      const fullPath = path.join(agentDir, file);
      const stat = fs.statSync(fullPath);
      if (stat.isFile() && file !== 'config.json' && file !== 'known_hosts.json' && !file.endsWith('.log')) {
        archive.file(fullPath, { name: file });
      }
    }
  } catch (err) {
    console.error('Error reading agent dir:', err);
  }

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