# Web Terminal — Phase 3 (production)

Hardened browser SSH terminal: JWT cookie auth, per-user accounts, optional TOTP, SSH host-key verification, audit log, rate limiting, HTTPS/WSS via nginx, systemd, backups.

Phase 1 = single-host terminal, Phase 2 = saved hosts + tabs, Phase 3 = this. All three compose; nothing from Phase 2 was removed.

## Requirements

- Node.js 18+
- nginx + certbot (for HTTPS)
- A user account on the target machines
- Bridged VM or public IP target

## Install

    npm install

## Environment

Copy `deploy/env.example` to `/etc/web-terminal/env` and fill in:

| Variable | Required | Purpose |
|---|---|---|
| `JWT_SECRET` | yes | HS256 signing key for session cookies (64 hex / 32 bytes) |
| `MASTER_KEY` | yes | AES-256-GCM key for saved host secrets |
| `ADMIN_USER`, `ADMIN_PASSWORD` | first run only | Bootstraps the first user when `users` table is empty |
| `SSH_HOST_KEY_POLICY` | no | `tofu` (default), `strict`, or `off` |
| `NODE_ENV` | no | `production` sets `Secure` cookie flag |
| `PORT`, `BIND_HOST` | no | Default `3000`, `127.0.0.1` (do NOT bind `0.0.0.0`) |

Generate secrets:

    node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

## Run (dev)

    JWT_SECRET=... MASTER_KEY=... ADMIN_USER=admin ADMIN_PASSWORD=changeme npm start

Open http://127.0.0.1:3000 — you will be redirected to `/login.html`.

## Auth flow

- `POST /api/auth/login` — bcrypt check, optional TOTP, sets `wt_token` (httpOnly, SameSite=Strict, Secure in prod, 8h)
- `GET /api/auth/me` — returns current user
- `POST /api/auth/logout` — clears cookie
- Rate limit: 5 login attempts per IP per minute (express-rate-limit)
- Every attempt is written to `auth_log`

### TOTP enrollment

    node -e "console.log(require('speakeasy').generateSecret().base32)"

    sqlite3 /opt/web-terminal/data/hosts.db \
      "UPDATE users SET totp_secret = '<base32-secret>' WHERE username = 'admin';"

Next login prompts for a 6-digit code (±1 window tolerance).

## SSH host-key verification

`ssh2` `hostVerifier` is wired with `hostHash: 'sha256'` against the `known_hosts` table.

- `tofu` (default) — first time a host is seen, its fingerprint is stored; later mismatches reject the connection
- `strict` — unknown hosts are rejected; pre-seed the table yourself
- `off` — no verification (insecure, dev only)

Manage stored keys:

    sqlite3 data/hosts.db "SELECT host, port, fingerprint, last_seen FROM known_hosts;"
    sqlite3 data/hosts.db "DELETE FROM known_hosts WHERE host='192.168.1.50';"

## Audit log

- `sessions_audit` — one row per SSH session (user, host_id, host_name, ip, started_at, ended_at, status)
- `auth_log` — one row per login attempt

Recent activity:

    sqlite3 data/hosts.db "
      SELECT username, host_name, ip, started_at, ended_at, status
      FROM sessions_audit ORDER BY id DESC LIMIT 20;"

    sqlite3 data/hosts.db "
      SELECT username, ip, success, reason, ts
      FROM auth_log ORDER BY id DESC LIMIT 20;"

## API surface

Public:
- `GET /api/health/live` → `{status, uptime_s}` (for uptime monitors)
- `POST /api/auth/login`

Requires valid JWT cookie:
- `GET /api/auth/me`, `POST /api/auth/logout`
- `GET /api/hosts`, `POST /api/hosts`, `PUT /api/hosts/:id`, `DELETE /api/hosts/:id`
- `GET /api/health`, `GET /api/health/ping?host=&port=`
- `WS /ws`

## Deployment (Ubuntu / Debian)

1. **Service user and directory**

       sudo useradd --system --home /opt/web-terminal --shell /usr/sbin/nologin webterm
       sudo mkdir -p /opt/web-terminal /etc/web-terminal
       sudo rsync -a --exclude node_modules --exclude data ./ /opt/web-terminal/
       cd /opt/web-terminal && sudo -u webterm npm install --omit=dev
       sudo chown -R webterm:webterm /opt/web-terminal /etc/web-terminal

2. **Env file** — copy `deploy/env.example` to `/etc/web-terminal/env`, fill in, `sudo chmod 600 /etc/web-terminal/env`

3. **systemd** — `sudo cp deploy/web-terminal.service /etc/systemd/system/` then:

       sudo systemctl daemon-reload
       sudo systemctl enable --now web-terminal
       sudo journalctl -u web-terminal -f

4. **nginx + TLS**

       sudo apt install nginx certbot python3-certbot-nginx
       sudo cp deploy/nginx.conf /etc/nginx/sites-available/web-terminal
       sudo ln -s /etc/nginx/sites-available/web-terminal /etc/nginx/sites-enabled/
       sudo certbot --nginx -d terminal.example.com

5. **Firewall** — only 80/443 exposed:

       sudo ufw allow 22/tcp
       sudo ufw allow 80/tcp
       sudo ufw allow 443/tcp
       sudo ufw enable

6. **fail2ban** — `/etc/fail2ban/jail.d/webterm.local`:

       [webterm]
       enabled  = true
       port     = http,https
       filter   = webterm
       logpath  = /var/log/nginx/access.log
       maxretry = 10
       findtime = 300
       bantime  = 3600

   `/etc/fail2ban/filter.d/webterm.conf`:

       [Definition]
       failregex = ^<HOST> .* "POST /api/auth/login HTTP/[0-9.]+" 401

7. **Backups** — daily via cron:

       sudo cp deploy/backup.sh /usr/local/bin/webterm-backup.sh
       sudo chmod 755 /usr/local/bin/webterm-backup.sh
       echo '15 3 * * * root /usr/local/bin/webterm-backup.sh' | sudo tee /etc/cron.d/webterm-backup

   `MASTER_KEY` is required to decrypt stored secrets — back it up separately (e.g. password manager). Without it, saved host credentials are unrecoverable.

## Security checklist

- [ ] `BIND_HOST=127.0.0.1` — app only reachable via nginx
- [ ] `JWT_SECRET` and `MASTER_KEY` are 32 random bytes, backed up offline
- [ ] `NODE_ENV=production` — cookies are `Secure`
- [ ] HTTPS enforced (nginx redirect + HSTS header in `deploy/nginx.conf`)
- [ ] `SSH_HOST_KEY_POLICY` is `tofu` or `strict` — never `off` on the internet
- [ ] `auth_log` reviewed for repeated `invalid_credentials` / `invalid_totp`
- [ ] `data/hosts.db` backups tested by restoring on a scratch host
- [ ] `ufw` restricts inbound to 22/80/443 only

## Backwards-compatibility with Phase 2

- The old `AUTH_TOKEN` / `?token=` WebSocket query param is gone; WS auth is now cookie-based.
- The old "set token" button is replaced with a logout button.
- Existing saved hosts, `MASTER_KEY`, and the font-size preference all still work.

## What's next (out of Phase 3 scope)

- Multi-user roles / per-host ACLs
- Session recording (asciinema-style) or command audit
- WebAuthn in place of TOTP