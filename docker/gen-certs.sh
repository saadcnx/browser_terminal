#!/usr/bin/env bash
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/certs"
mkdir -p "$DIR"
if [[ -f "$DIR/webterm.crt" && -f "$DIR/webterm.key" ]]; then
  echo "certs already present in $DIR"
  exit 0
fi
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout "$DIR/webterm.key" \
  -out "$DIR/webterm.crt" \
  -subj "/CN=${CERT_CN:-3.27.233.182}"
chmod 600 "$DIR/webterm.key"
echo "generated: $DIR/webterm.crt, $DIR/webterm.key"