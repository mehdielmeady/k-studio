#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo "Starting K STUDIO. at http://localhost:8899"
exec .venv/bin/python -u -m uvicorn backend.main:app --host 127.0.0.1 --port 8899
