'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const { bootstrapAdmin } = require('./db');
const { userFromRequest, requireAuth } = require('./middleware/auth');
const authRouter = require('./routes/auth');
const hostsRouter = require('./routes/hosts');
const healthRouter = require('./routes/health');
const agentRouter = require('./routes/agent');
const ws = require('./routes/ws');

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET env var is required');
  process.exit(1);
}
if (!process.env.MASTER_KEY) {
  console.error('MASTER_KEY env var is required');
  process.exit(1);
}

try { bootstrapAdmin(); }
catch (err) {
  console.error('bootstrap failed:', err.message);
  process.exit(1);
}

const PORT = Number(process.env.PORT) || 3000;
const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'too_many_attempts' },
});

app.post('/api/auth/login', loginLimiter);
app.use('/api/auth', authRouter);

app.get('/api/health/live', (req, res) => {
  res.json({ status: 'ok', uptime_s: Math.floor(process.uptime()) });
});

app.use('/api/hosts', requireAuth, hostsRouter);
app.use('/api/agent', requireAuth, agentRouter);
app.use('/api/health', requireAuth, healthRouter);

app.get('/', (req, res, next) => {
  const user = userFromRequest(req);
  if (!user) return res.redirect('/login.html');
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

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

server.listen(PORT, BIND_HOST, () => {
  console.log(`web-terminal (phase 3) -> http://${BIND_HOST}:${PORT}`);
  console.log(`env=${process.env.NODE_ENV || 'development'} hostKeyPolicy=${process.env.SSH_HOST_KEY_POLICY || 'tofu'}`);
});