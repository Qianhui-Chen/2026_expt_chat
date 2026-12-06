#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

# 前端生产构建
pnpm --dir frontend install --frozen-lockfile
(cd frontend && pnpm build)

# 后端依赖（项目级虚拟环境；沙箱访问 pypi.org 慢，用阿里云镜像）
if command -v uv >/dev/null 2>&1; then
  (cd backend && uv venv .venv && uv pip install --python .venv/bin/python --index-url https://mirrors.aliyun.com/pypi/simple/ -r requirements.txt)
else
  (cd backend && python3 -m venv .venv && .venv/bin/pip install --index-url https://mirrors.aliyun.com/pypi/simple/ -r requirements.txt)
fi