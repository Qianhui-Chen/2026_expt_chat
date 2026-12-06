#!/usr/bin/env bash
# 将 Coze 平台项目环境变量（如 PGDATABASE_URL）注入当前 shell。
# 仅在沙箱/平台环境存在 coze_workload_identity 时生效；本地开发静默跳过。
set -uo pipefail

if ! command -v python3 >/dev/null 2>&1; then
  return 0 2>/dev/null || exit 0
fi

# 已注入过则跳过（允许子 shell 重复 source）
if [ "${COZE_DB_ENV_LOADED:-}" = "1" ]; then
  return 0 2>/dev/null || exit 0
fi

# 只拉取数据库相关变量，避免覆盖用户显式设置的其他变量
DB_KEYS="PGDATABASE_URL PGDATABASE PGHOST PGPORT PGUSER PGPASSWORD PGSSLMODE PGCHANNELBINDING DATABASE_URL"
EXPORT_LINES=$(
  python3 - "$DB_KEYS" <<'PYEOF' 2>/dev/null || true
import sys, os
try:
    from coze_workload_identity import Client
except Exception:
    sys.exit(0)
keys = set(sys.argv[1].split())
client = Client()
try:
    for ev in client.get_project_env_vars():
        if ev.key in keys and not os.environ.get(ev.key):
            print(f"export {ev.key}='{ev.value}'")
finally:
    client.close()
PYEOF
)

if [ -n "$EXPORT_LINES" ]; then
  eval "$EXPORT_LINES"
  export COZE_DB_ENV_LOADED=1
fi

return 0 2>/dev/null || exit 0