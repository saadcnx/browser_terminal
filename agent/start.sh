#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f config.json ] && [ -f config.example.json ]; then
  cp config.example.json config.json
  echo "Created config.json from config.example.json"
  echo "Edit agentToken in config.json before running again."
  exit 0
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm install
fi

exec node agent.js