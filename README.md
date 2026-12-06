# Web Terminal - Phase 2

Browser SSH terminal with saved hosts, tabs (multi-session), and private-key auth.

## Requirements

- Node.js 18+
- SSH access to target machines (VM on bridged network, or public IP servers)

## Setup

    npm install

Generate a master key (used to encrypt saved passwords and private keys at rest):

    node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

Run with both secrets set:

    MASTER_KEY=<64 hex chars> \
    AUTH_TOKEN=<long random secret> \
    npm start

Open http://localhost:3000

## How to use

- **Saved hosts** — click "+ Add host" in the sidebar. Passwords and private keys are encrypted with AES-256-GCM using `MASTER_KEY`; plaintext is never written to disk.
- **Multi-session tabs** — each connected host opens in its own tab. Tabs are independent; closing one leaves the rest running.
- **Ping** — click the `…` icon on a saved host to TCP-test reachability (green = up, red = down). Checks the port, not SSH auth.
- **Reconnect** — double-click a tab's status badge after it shows `closed` or `error` to retry with the same params.
- **Quick connect** — ad-hoc sessions (not saved) via the sidebar form.
- **Auth token** — prompted once per browser tab; stored in `sessionStorage`. Click the key icon in the bottom-left to change it.
- **Font size** — A-/A+/reset buttons (persisted in `localStorage`).

## Data

- SQLite DB: `data/hosts.db` (auto-created).
- Encryption key: `MASTER_KEY`. **If lost, all saved secrets become unreadable.** Back it up.
- `.gitignore` already excludes `data/` and `.env`.

## API

- `GET /api/hosts` — list saved hosts (secrets never returned)
- `POST /api/hosts` — create host `{name, host, port, username, auth_type, secret, passphrase?}`
- `PUT /api/hosts/:id` — update host (omit `secret` to keep existing; required if `auth_type` changes)
- `DELETE /api/hosts/:id` — delete host
- `GET /api/health` — `{status, sessions, uptime_s}`
- `GET /api/health/ping?host=<ip>&port=<n>` — TCP reachability (200 ok, 502 fail)
- `WS /ws?token=<AUTH_TOKEN>` — SSH bridge; send `{type:'connect', hostId}` for saved hosts or `{type:'connect', host, port, username, password|privateKey}` for ad-hoc

## Phase 2 limits (resolved in Phase 3)

- HTTP/WS only — add HTTPS/WSS before exposing to the internet
- Token auth (not JWT)
- SSH host-key verification disabled
- No audit log
- No 2FA / login page

## Windows note

`better-sqlite3` ships prebuilt binaries for win32-x64 on Node 18/20/22. If `npm install` fails to compile it, install Visual Studio Build Tools or switch to a Node version with a prebuilt binary. If you want zero native deps, Phase 3 can swap it for a JSON-file store without changing the API.