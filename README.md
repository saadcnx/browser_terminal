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

## Phase 1 limitations (resolved later)

- Only IPv4 addresses in `allowedLanCidr` — hostnames are rejected
- No SSH host-key verification (TOFU arrives in Phase 3)
- No auto-start on boot (Phase 3)
- No `.exe` packaging (Phase 3)
- Frontend integration and sidebar status indicator are Phase 2