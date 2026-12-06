# Web Terminal - Phase 1

Browser-based SSH terminal. Connect to any VM or server with IPv4 from your browser via WebSocket + ssh2.

## Requirements

- Node.js 18+
- SSH access to target machine (VM on bridged network, or public IP server)

## Run

    npm install
    AUTH_TOKEN=yourSecret npm start

Open http://localhost:3000 in a browser. Enter the auth token when prompted, fill host/port/username/password, click Connect.

## Notes

- Node.js server must run on a machine that can reach the target over SSH.
- For a bridged VM (e.g. 192.168.1.50), start the server on the same host that runs the VM.
- For public servers, any host with internet egress works.
- Phase 1 limitations: HTTP only, single session per page, no saved hosts, no login (token only). See Phase 2 and Phase 3 for the roadmap.