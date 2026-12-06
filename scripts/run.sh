#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

# 从 .preview 读取对外端口，读不到 fallback 5000
EXPOSE_PORT=$(awk -F '[ =]+' '/^expose_port/ {gsub(/[^0-9]/, "", $2); print $2; exit}' .preview 2>/dev/null || echo 5000)

# 注入平台项目环境变量（PGDATABASE_URL 等，本地开发无则跳过）
source "$SCRIPT_DIR/load_env.sh"

# 清理残留（前端对外端口 + vite proxy 目标端口；绝不碰 9000）
fuser -k "${EXPOSE_PORT}/tcp" 2>/dev/null || true
fuser -k 8000/tcp 2>/dev/null || true
sleep 1

# 后台启动 FastAPI（vite proxy 的目标）
(
  cd backend
  nohup .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 > /tmp/anger-backend.log 2>&1 &
)

# 等待后端就绪
for _ in $(seq 1 30); do
  curl -sf http://127.0.0.1:8000/health >/dev/null 2>&1 && break
  sleep 1
done

# 前台启动 vite dev server（对外暴露 EXPOSE_PORT）
cd frontend
exec pnpm exec vite --host 0.0.0.0 --port "$EXPOSE_PORT"