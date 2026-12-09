# Anger Experiment Platform

基于 `实验pipeline.md` 实现的前后端分离实验平台。

## 功能

- 被试在验证码页输入问卷给出的数字 1–4，进入对应实验组
- 流程：输入系统代码 → 描述矛盾 → 5 轮聊天 → 任意回复后复制机器人验证码
- 全程记录：点击行为、页面停留时间、聊天记录、时间戳
- DeepSeek 驱动聊天
- AI 回复按每字 30ms 显示；慢速组在 API 返回后额外停顿 6 秒
- 第 5 轮使用四组完全相同的固定建议和两次 6 秒停顿
- 提示词按支持 / 反对立场分支，见 [docs/PROMPTS.md](docs/PROMPTS.md)

## 项目结构

```
anger_2026/
├── backend/          # Python FastAPI
├── docs/
│   └── PROMPTS.md    # AI 提示词完整说明
└── frontend/         # React + TypeScript + Vite
```

## 启动方式

### 1. 后端

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
```

编辑 `.env`，填入 `DEEPSEEK_API_KEY`。未配置时会使用模拟回复，便于本地调试 UI。

```bash
uvicorn app.main:app --reload --port 8000
```

### 2. 前端

```bash
cd frontend
npm install
npm run dev
```

浏览器打开：http://localhost:5173（默认进入 `#/instruction`）

### Vercel 部署

仓库根目录的 `vercel.json` 会构建 `frontend`，并将 `/api/*` 和 `/health` 转发到 `api/index.py` 中的 FastAPI 应用。Vercel 项目需要配置以下生产环境变量：

- `DEEPSEEK_API_KEY`：DeepSeek API Key。
- `DATABASE_URL`：持久化 PostgreSQL 连接串。Vercel Functions 不能使用项目内的 SQLite 文件保存正式实验数据。
- `DEEPSEEK_MODEL`：可选，默认 `deepseek-chat`。
- `DEEPSEEK_BASE_URL`：可选，默认 `https://api.deepseek.com`。

Vercel 项目的 Root Directory 应保持为仓库根目录。添加或修改环境变量后需要重新部署。

## 实验条件与完成代码

问卷系统代码与实验条件、机器人验证码的映射如下：

| 系统代码 | 立场 | 回复速度 | 机器人验证码 |
|----------|------|----------|--------------|
| 1 | 支持 | 快速 | CB001 |
| 2 | 支持 | 慢速 | CB002 |
| 3 | 反对 | 快速 | CB003 |
| 4 | 反对 | 慢速 | CB004 |

流程：#/instruction（系统代码输入页）→ #/chat（先描述矛盾，再正式聊天）。第 5 轮后输入任意内容，聊天记录中直接显示机器人验证码。

前端静态资源使用相对路径（`vite.base = "./"`），可直接把 `frontend/dist` 放到朋友服务器子目录，避免图片写成站根绝对路径后裂图。

## 数据存储

SQLite 默认保存在 `backend/experiment.db`。

### 为什么自变量在 `user_sessions` 而不是 `chat_messages`？

emotion 与 position 两个历史数据库列现在分别保存立场和回复速度，它们是**被试层面**（between-subjects）的自变量。chat_messages 通过 session_id 关联到同一会话。

### 表结构概要

#### `user_sessions`（每名被试一条）

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | INTEGER | 会话主键（`session_token`） |
| completion_code | TEXT | 机器人验证码：CB001–CB004 |
| **emotion** | **INTEGER** | **立场：0 = support，1 = oppose** |
| **position** | **INTEGER** | **回复速度：0 = fast，1 = slow** |
| emotion_label | TEXT | 内部用：support / oppose |
| position_label | TEXT | 内部用：fast / slow |
| `fill_date` | DATE | 被试开始填写、创建 session 当天的日期 |
| `ai_round_count` | INTEGER | AI 回复轮数 |
| `chat_finished` | INTEGER | 聊天是否结束 |
| `experiment_finished` | INTEGER | 实验是否完成 |
| `created_at` | DATETIME | 创建时间 |

#### `chat_messages`（每条消息一行）

| 字段 | 说明 |
|------|------|
| `session_id` | 关联 `user_sessions.id` |
| `role` | `user` / `assistant` |
| `content` | 消息正文 |
| `round_number` | AI 轮次（用户消息可为空） |
| `timestamp` | 时间戳 |

#### `click_events` / `page_events`

点击与页面停留记录，均通过 `session_id` 关联会话。

### 导出示例（SQL）

```sql
SELECT
  s.id AS session_id,
  s.completion_code,
  s.emotion,
  s.position,
  m.role,
  m.content,
  m.round_number,
  m.timestamp
FROM chat_messages m
JOIN user_sessions s ON s.id = m.session_id
ORDER BY s.id, m.timestamp;
```

## API 概览

- `POST /api/session/start` — 创建会话并随机分组
- `GET /api/session/{id}` — 查询会话状态
- `POST /api/experiment/complete` — 标记实验完成，返回 `completion_code`
- `POST /api/events/click`
- `POST /api/events/page-leave`
- `GET /api/chat/{session_token}`
- `POST /api/chat/send-stream`
- `GET /api/config`
