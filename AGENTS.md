## 项目概述

愤怒（Anger）实验平台：心理学在线实验，被试输入系统代码（1–4）进入对应实验组，经历"描述矛盾 → 8 轮 AI 闲聊 → 获得机器人验证码"的完整流程。全流程埋点记录点击、页面停留、聊天与时延数据，用于分析立场（支持/反对）与回复速度（快/慢）对情绪的影响。人工智能由 DeepSeek 驱动，未配置 API Key 时使用模拟回复。

## 技术栈

- 前端：React 18 + TypeScript + Vite 5（`frontend/`），react-router-dom 哈希路由，包管理器 pnpm
- 后端：Python 3.12 + FastAPI + SQLAlchemy（`backend/`），虚拟环境 `backend/.venv`，依赖安装用 uv
- 数据库：SQLite（`backend/experiment.db`，本地开发默认）；Coze 平台部署自动连接平台托管 PostgreSQL（环境变量 `PGDATABASE_URL`）。后端按 `PGDATABASE_URL` > `DATABASE_URL` > SQLite 顺序选库（`config.py` 用 `AliasChoices`）
- 数据管理页（`/#/admin`）：管理员密码登录后查看/下载全部实验数据（CSV 单表、ZIP 全量），鉴权用 `ADMIN_PASSWORD`（默认 `anger-admin-2025`，部署务必改）
- 部署：Vercel（`vercel.json` + `api/index.py`）；本平台（Coze）单产物部署由 FastAPI 托管 `frontend/dist`

## 目录结构

```
backend/app/        # FastAPI 应用
  main.py           # 入口：建表迁移、路由、静态托管（dist 存在时挂载 /）
  routes.py         # /api/* 全部路由
  admin_routes.py   # /api/admin/* 数据查看/下载（管理员鉴权）
  services.py       # 会话/聊天/流式逻辑
  conditions.py     # 实验条件（1-4 分组）与完成码
  schemas.py        # Pydantic 模型
  database.py       # engine/session
  migrations.py     # schema 迁移
backend/tests/      # pytest 单测
frontend/src/       # React 页面（pages/ 含 AdminPage）、api.ts、context/、hooks/
docs/               # PROMPTS.md、REPLY_TIMING.md
scripts/            # build.sh / run.sh（预览）、deploy_build.sh / deploy_run.sh（部署）、load_env.sh（平台环境注入）
api/index.py        # Vercel Python 入口（import backend.app.main）
```

## 关键入口 / 核心模块

- 后端入口：`backend/app/main.py` 的 `app`（uvicorn `app.main:app`）
- 前端入口：`frontend/index.html` → `src/main.tsx` → `src/App.tsx`
- 实验条件映射（README 有完整表，勿改）：系统代码 1/2/3/4 → 支持快/支持慢/反对快/反对慢；完成码 CB001–CB004
- 前端 API 基址：`src/config.ts` / `api.ts` 使用相对路径 `/api`，vite dev 下经 proxy 转发到 `127.0.0.1:8000`

## 运行与预览

- 预览型项目（`project_type = "web"`）：`.coze` 的 `[dev]` 指向 `scripts/build.sh`（装依赖）与 `scripts/run.sh`（后端起 uvicorn 于 8000，前台 vite dev 于 5000 对外）
- `.preview` 声明 `expose_port = 5000`，脚本从该文件读端口，不 hardcode
- 手动本地：后端 `cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000`；前端 `cd frontend && pnpm dev`（需后端在 8000）
- 后端 `.env` 由 `.env.example` 复制，无 `DEEPSEEK_API_KEY` 时走模拟回复
- 平台数据库接入：`scripts/load_env.sh` 通过 workload identity 拉取项目环境变量（`PGDATABASE_URL` 等）注入 shell；`run.sh`/`deploy_run.sh` 启动前 source 它，本地开发无该 SDK 时静默跳过（沿用 SQLite）
- 部署：`[deploy]` build/run 脚本；`frontend/dist` 由 FastAPI 在 5000 托管，单端口同时提供页面与 API

## 用户偏好与长期约束

- Node 项目只用 pnpm；Python 用 uv + 项目级虚拟环境
- 更换后端依赖源为阿里云镜像（`https://mirrors.aliyun.com/pypi/simple/`）：沙箱访问 pypi.org 极慢
- 前端调用本项目接口一律相对路径 `/api`，不硬编码域名/IP/localhost

## 常见问题和预防

- 预览起不来：先看 `scripts/run.sh` 是否已清 5000/8000 残留（`fuser -k`），后端必须先在 127.0.0.1:8000 就绪（`/health` 探测）
- 聊天接口无返回：确认后端 `.env` 的 `DEEPSEEK_API_KEY`；无 Key 时是模拟回复，属正常
- 依赖安装慢/失败：使用阿里云 PyPI 镜像重装；uv 安装在 `$HOME/.local/bin`，脚本内已显式导出 PATH
- 前端包管理器已由 npm 迁移为 pnpm（`pnpm-lock.yaml`），存量 `package-lock.json` 已删除，勿用 npm/yarn
- `backend/.venv` 与 `frontend/node_modules` 不入库；`experiment.db` 本地数据不入库
- 部署后端依赖安装走 `deploy_build.sh`：uv 不可用时回退 `python3 -m venv` + pip
- 管理页访问入口：`/#/admin`；登录密码取环境变量 `ADMIN_PASSWORD`，默认值见 `config.py`/`.env.example`，上线前务必改为强密码
- `tests/test_conditions.py::test_temperature_remains_point_seven` 已知失败：`conditions.py` 的 `get_temperature` 恒返回 0.5，测试期望首轮 0.7（尚未统一口径，勿误认为本次改动引入）