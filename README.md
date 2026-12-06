# webterm-agent — Phase 1

Local bridge agent. Runs on your PC, exposes private LAN VMs (192.168.x.x / 10.x.x.x / 172.16-31.x.x) to the browser terminal via `ws://127.0.0.1:9000`.

The browser page is served from AWS over HTTPS, but `ws://127.0.0.1` is exempt from mixed-content blocking in all modern browsers. Data flows: browser → 127.0.0.1 → agent → SSH → VM. AWS never sees SSH traffic.

## Requirements

- Node.js 18+ on the PC that runs VirtualBox
- SSH server running in the target VM (`sudo systemctl status ssh`)
- VM on **Bridged Adapter** in VirtualBox (so it has a 192.168.x.x address)

## Setup

    cd agent
    npm install

Generate a token:

    node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"

Copy `config.example.json` to `config.json`, paste the token into `agentToken`, and adjust `allowedLanCidr` if your LAN is not 192.168.x.x. Keep the token private — anyone with it plus access to your PC's localhost can SSH through this agent.

## Run

Windows:

    start.bat

Linux / macOS:

    chmod +x start.sh
    ./start.sh

Expected output:

    webterm agent listening on ws://127.0.0.1:9000
    allowed LAN CIDRs: 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12
    agent version: 1.0.0

## Probe (sanity checks)

    node probe.js 192.168.1.50:22

Checks: (1) WebSocket on 127.0.0.1:9000 accepts `hello` and replies `ready`; (2) TCP port 22 on the VM is reachable from this PC.

## Phase 1 test — manual connect from DevTools

1. Open `https://3.27.233.182/` in your browser, log in.
2. Open DevTools (F12) → Console.
3. Paste:

       const token = '<config.agentToken>';
       const ws = new WebSocket('ws://127.0.0.1:9000');
       ws.addEventListener('open', () => {
         ws.send(JSON.stringify({ type: 'hello', token }));
         ws.send(JSON.stringify({ type: 'connect', host: '192.168.1.50', port: 22, username: 'user', password: 'pass' }));
       });
       ws.addEventListener('message', (ev) => console.log(JSON.parse(ev.data)));

4. Expect `{ type: 'status', message: 'ready' }` then `{ type: 'status', message: 'connected' }` and `{ type: 'data', data: '...' }` with the SSH banner. Type `ls` and press Enter — you will see `{ type: 'input', ... }` echo not needed since you're sending manually:

       ws.send(JSON.stringify({ type: 'input', data: 'ls\n' }));

5. Close DevTools → agent logs "connection closed", SSH session ends.

## Message protocol

| Type | Direction | Payload |
|---|---|---|
| `hello` | browser → agent | `{ token }` — must be first message |
| `connect` | browser → agent | `{ host, port, username, password?, privateKey?, passphrase? }` |
| `input` | browser → agent | `{ data }` |
| `resize` | browser → agent | `{ cols, rows }` |
| `disconnect` | browser → agent | — |
| `ping` | browser → agent | — |
| `pong` | agent → browser | — |
| `data` | agent → browser | `{ data }` |
| `status` | agent → browser | `{ message, agentVersion? }` |
| `error` | agent → browser | `{ message }` |

## Hardening (Phase 3)

### SSH host-key verification (TOFU)

By default the agent uses Trust On First Use (TOFU):

- First connect to a host stores its `sha256` fingerprint in `known_hosts.json`.
- Subsequent connects must match. Mismatch → connection refused (possible MITM).
- `"hostKeyPolicy": "strict"` rejects any unknown host outright.
- `"hostKeyPolicy": "off"` disables verification (dev only — never on a real LAN).

Every first-seen or mismatch event is logged with a timestamp. The file is written with mode `0600`.

Inspect or clear known hosts:

    node forget-host.js --list
    node forget-host.js 192.168.1.50:22
    node forget-host.js --all

### Rate limits

`maxConnectAttempts` (default `5`) caps failed SSH connect attempts per WebSocket. Once exceeded, the WS closes with code `1011` and the browser tab shows the error. The counter resets on a successful connection — a flaky network plus manual retries is fine; brute-force guessing is not.

### Auto-start

Windows (run as Administrator):

    powershell -ExecutionPolicy Bypass -File install-windows.ps1

Creates a Task Scheduler entry `WebtermAgent` that runs at logon. Remove:

    Unregister-ScheduledTask -TaskName 'WebtermAgent' -Confirm:$false

Linux (systemd user unit):

    mkdir -p ~/.config/systemd/user
    cp webterm-agent.service ~/.config/systemd/user/
    systemctl --user daemon-reload
    systemctl --user enable --now webterm-agent
    systemctl --user status webterm-agent

Edit `WorkingDirectory` and `ExecStart` inside the unit to match your install path first.

macOS:

    cp com.webterm.agent.plist ~/Library/LaunchAgents/
    launchctl load ~/Library/LaunchAgents/com.webterm.agent.plist

Edit the two paths inside the plist first.

### Packaging (single-file binary)

`pkg` bundles the agent into a standalone binary:

    npm install --save-dev pkg
    npm run build:win     # dist/webterm-agent-win-x64.exe
    npm run build:linux   # dist/webterm-agent-linux-x64
    npm run build:mac     # dist/webterm-agent-macos-x64

The binary reads `config.json` and `known_hosts.json` from the directory it runs in. Ship those alongside the binary, or let the binary create `config.json` from `config.example.json` on first run and prompt the user to edit it.

### Backup and reset

    node backup.js                    # writes backups/agent-backup-<stamp>.json
    node reset.js --known-hosts       # forget all stored host keys
    node reset.js --rotate-token      # generate a new agentToken

Restore: stop the agent, decode the backup JSON, copy `config.json` and `known_hosts.json` back into `agent/`, restart. If you rotated the token, update the browser token (sidebar 🔑).

## Resolved since Phase 1

- ✅ SSH host-key verification (TOFU / strict / off)
- ✅ Per-connection rate limiting on failed SSH attempts
- ✅ Auto-start on logon (Windows / Linux / macOS templates)
- ✅ Single-file packaging (`.exe`, Linux, macOS binaries)
- ✅ Backup and reset utilities
- ✅ Frontend route selection with agent status indicator (Phase 2)

## Remaining non-goals

- IPv6 LAN hosts (only IPv4 CIDRs in `allowedLanCidr`)
- Agent-side audit database (session events log to stdout only)
- Self-update flow (binaries are immutable; user replaces them manually)