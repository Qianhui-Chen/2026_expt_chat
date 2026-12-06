#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

PORT=5000

usage() {
  echo "Usage: $0 -p <port>"
  exit 0
}

while getopts "p:h" opt; do
  case "$opt" in
    p) PORT="$OPTARG" ;;
    h) usage ;;
    \?) echo "Invalid option: -$OPTARG" >&2; exit 1 ;;
  esac
done

export PORT
# 注入平台项目环境变量（PGDATABASE_URL 等，无则跳过）
# shellcheck source=load_env.sh
source "$SCRIPT_DIR/load_env.sh"
cd backend
if [ -x ".venv/bin/uvicorn" ]; then
  exec .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT"
else
  exec python -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT"
fi