'use strict';

const path = require('path');
const http = require('http');
const express = require('express');

let hostsRouter;
let healthRouter;
let ws;
try {
  hostsRouter = require('./routes/hosts');
  healthRouter = require('./routes/health');
  ws = require('./routes/ws');
} catch (err) {
  console.error('startup failed:', err.message);
  process.exit(1);
}

const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/hosts', hostsRouter);
app.use('/api/health', healthRouter);

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'invalid json' });
  }
  console.error(err);
  res.status(500).json({ error: 'internal error' });
});

const server = http.createServer(app);
const sessionCount = ws.attach(server);
app.locals.sessionCount = sessionCount;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`web-terminal (phase 2) -> http://0.0.0.0:${PORT}`);
  console.log(`AUTH_TOKEN=${process.env.AUTH_TOKEN || 'change-me-please'}`);
  console.log(`MASTER_KEY=${process.env.MASTER_KEY ? 'set' : 'MISSING — set it before use'}`);
});