import { apiUrl } from "./utils/apiUrl";

export interface SessionState {
  session_token: number;
  attempt_number: number;
  stance: "support" | "oppose";
  reply_speed: "fast" | "slow";
  completion_code?: string | null;
}

export interface SessionResponse {
  attempt_number: number;
  stance: "support" | "oppose";
  reply_speed: "fast" | "slow";
  ai_round_count: number;
  chat_finished: boolean;
  experiment_finished: boolean;
  completion_code: string | null;
}

export interface ChatMessageDTO {
  role: string;
  content: string;
  round_number: number | null;
  timestamp: string;
}

export interface ChatHistoryResponse {
  messages: ChatMessageDTO[];
  ai_round_count: number;
  chat_finished: boolean;
  stance: "support" | "oppose";
  reply_speed: "fast" | "slow";
}

export interface ChatSendResponse {
  user_message: ChatMessageDTO;
  ai_message: ChatMessageDTO | null;
  ai_round_count: number;
  chat_finished: boolean;
  experiment_finished: boolean;
  completion_code: string | null;
  stance: "support" | "oppose";
  reply_speed: "fast" | "slow";
}

export interface ChatStreamDonePayload {
  ai_message: ChatMessageDTO | null;
  ai_round_count: number;
  chat_finished: boolean;
  experiment_finished: boolean;
  completion_code: string | null;
  stance: "support" | "oppose";
  reply_speed: "fast" | "slow";
}

export interface ChatStreamCallbacks {
  onUserMessage?: (message: ChatMessageDTO) => void;
  onThinking?: () => void;
  onToken?: (delta: string) => void;
  onDone?: (payload: ChatStreamDonePayload) => void | Promise<void>;
  onError?: (message: string) => void;
}

export interface AppConfig {
  max_ai_rounds: number;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(url), {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({ detail: "请求失败" }));
    const detail = data.detail;
    if (typeof detail === "string") {
      throw new Error(detail);
    }
    if (Array.isArray(detail) && detail.length > 0) {
      throw new Error(detail.map((item: { msg?: string }) => item.msg ?? "请求失败").join("；"));
    }
    throw new Error(`请求失败（HTTP ${response.status}）`);
  }
  const body = await response.text();
  if (!body.trim()) {
    throw new Error(`接口返回空内容（HTTP ${response.status}），请检查前端 VITE_API_BASE_URL 是否指向后端 Web Service，并确认后端部署成功。`);
  }
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error("接口未返回有效 JSON，请检查 API 地址是否误指向 Static Site，以及后端运行日志。");
  }
}

function parseSseBlock(block: string): { event: string; data: string } | null {
  const lines = block.split("\n");
  let event = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  return { event, data: dataLines.join("\n") };
}

export const api = {
  getConfig: () => request<AppConfig>("/api/config"),
  startSession: (entry_code: string) =>
    request<SessionState>("/api/session/start", {
      method: "POST",
      body: JSON.stringify({ entry_code }),
    }),
  getSession: (session_token: number) =>
    request<SessionResponse>(`/api/session/${session_token}`),
  logClick: (session_token: number, page: string, element: string) =>
    request<{ ok: boolean }>("/api/events/click", {
      method: "POST",
      body: JSON.stringify({ session_token, page, element }),
    }),
  logPageLeave: (
    session_token: number,
    page: string,
    entered_at: string,
    left_at: string
  ) =>
    request<{ ok: boolean; dwell_ms: number }>("/api/events/page-leave", {
      method: "POST",
      body: JSON.stringify({ session_token, page, entered_at, left_at }),
    }),
  getChatHistory: (session_token: number) =>
    request<ChatHistoryResponse>(`/api/chat/${session_token}`),
  sendChat: (session_token: number, message: string) =>
    request<ChatSendResponse>("/api/chat/send", {
      method: "POST",
      body: JSON.stringify({ session_token, message }),
    }),
  sendChatStream: async (
    session_token: number,
    message: string,
    callbacks: ChatStreamCallbacks,
    signal?: AbortSignal
  ) => {
    const response = await fetch(apiUrl("/api/chat/send-stream"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_token, message }),
      signal,
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({ detail: "请求失败" }));
      const detail = data.detail;
      const messageText =
        typeof detail === "string"
          ? detail
          : `请求失败（HTTP ${response.status}）`;
      callbacks.onError?.(messageText);
      throw new Error(messageText);
    }

    if (!response.headers.get("content-type")?.includes("text/event-stream")) {
      throw new Error("聊天接口未返回流式数据，请检查 VITE_API_BASE_URL 与后端部署。");
    }
    if (!response.body) {
      const err = "流式响应不可用";
      callbacks.onError?.(err);
      throw new Error(err);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let receivedDone = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        if (!block.trim()) {
          continue;
        }

        const parsed = parseSseBlock(block);
        if (!parsed) {
          continue;
        }

        const payload = JSON.parse(parsed.data) as Record<string, unknown>;

        switch (parsed.event) {
          case "user_message": {
            const userMsg = JSON.parse(parsed.data) as ChatMessageDTO;
            callbacks.onUserMessage?.(userMsg);
            break;
          }
          case "thinking":
            callbacks.onThinking?.();
            break;
          case "token":
            callbacks.onToken?.(String(payload.delta ?? ""));
            break;
          case "done": {
            receivedDone = true;
            const donePayload = JSON.parse(parsed.data) as ChatStreamDonePayload;
            await callbacks.onDone?.(donePayload);
            break;
          }
          case "error": {
            const messageText = String(payload.message ?? "请求失败");
            callbacks.onError?.(messageText);
            throw new Error(messageText);
          }
          default:
            break;
        }
      }
    }
    if (!receivedDone) {
      throw new Error("回复连接提前结束，请检查后端运行日志后重试。");
    }
  },
};

export const SESSION_KEY = "anger_experiment_session";

export function saveSession(data: SessionState) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(data));
  window.dispatchEvent(new Event("anger-session-updated"));
}

export function loadSession(): SessionState | null {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SessionState;
  } catch {
    return null;
  }
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event("anger-session-updated"));
}

function isSessionMissingError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /会话不存在|HTTP 404|404/.test(message);
}

export async function refreshActiveSession(): Promise<SessionState | null> {
  const existing = loadSession();
  if (existing) {
    try {
      const data = await api.getSession(existing.session_token);
      if (!data.experiment_finished) {
        const session: SessionState = {
          session_token: existing.session_token,
          attempt_number: data.attempt_number,
          stance: data.stance,
          reply_speed: data.reply_speed,
          completion_code: data.completion_code,
        };
        saveSession(session);
        return session;
      }
      clearSession();
    } catch (err) {
      // 仅会话真正不存在时丢弃本地；网络/代理抖动时继续用本地 session，避免底部闪「请求失败」
      if (isSessionMissingError(err)) {
        clearSession();
      } else {
        return {
          ...existing,
        };
      }
    }
  }

  return null;
}
