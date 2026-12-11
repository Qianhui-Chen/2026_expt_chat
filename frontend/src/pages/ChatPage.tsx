import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { api, loadSession, saveSession, type ChatStreamDonePayload } from "../api";
import { trackClick, usePageTracking } from "../hooks/usePageTracking";
import { autoResizeTextarea } from "../utils/autoResizeTextarea";
import { ReplyTimingTracker, retryReplyTimings } from "../utils/replyTiming";

function renderInlineBold(text: string, keyPrefix: string): ReactNode[] {
  return [<span key={keyPrefix}>{text}</span>];
}

function renderMessageContent(text: string): ReactNode {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const bulletMatch = /^[-•*]\s+(.*)$/.exec(lines[i].trim());
    if (bulletMatch) {
      const items: string[] = [];
      while (i < lines.length) {
        const match = /^[-•*]\s+(.*)$/.exec(lines[i].trim());
        if (!match) break;
        items.push(match[1]);
        i += 1;
      }
      blocks.push(
        <ul key={`list-${blocks.length}`} className="message-bullet-list">
          {items.map((item, index) => (
            <li key={index}>{renderInlineBold(item, `li-${blocks.length}-${index}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length && !/^[-•*]\s+/.test(lines[i].trim())) {
      paraLines.push(lines[i]);
      i += 1;
      if (i < lines.length && /^[-•*]\s+/.test(lines[i].trim())) break;
    }
    const para = paraLines.join("\n");
    if (para.length > 0) {
      blocks.push(
        <div key={`text-${blocks.length}`} className="message-text-block">
          {renderInlineBold(para, `text-${blocks.length}`)}
        </div>
      );
    }
  }

  return blocks;
}
interface MessageBubbleProps {
  role: string;
  content: string;
  isSupport: boolean;
  animate?: boolean;
  isStreaming?: boolean;
  isWaiting?: boolean;
}

function MessageBubble({
  role,
  content,
  isSupport,
  animate = false,
  isStreaming = false,
  isWaiting = false,
}: MessageBubbleProps) {
  const isAssistant = role === "assistant";
  const hasAngerOutput = isStreaming || content.length > 0;
  const showAngerStyle = isAssistant && isSupport && hasAngerOutput;

  if (isAssistant && !content && !isStreaming && !isWaiting) {
    return null;
  }

  const bubbleClasses = [
    "message-bubble",
    isAssistant ? "ai-bubble" : "user-bubble",
    showAngerStyle ? "anger-bubble" : "",
    isStreaming && showAngerStyle ? "anger-streaming" : "",
    animate && showAngerStyle ? "anger-animate anger-enter" : "",
    animate && isAssistant && !isSupport ? "neutral-animate" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const bubble = (
    <div className={bubbleClasses}>
      <div className="message-body">
        {isStreaming
          ? <span className="streaming-text">{content}</span>
          : renderMessageContent(content)}
        {isWaiting && (
          <span className="reply-waiting-dots" role="status" aria-label="等待回复">
            <span /><span /><span />
          </span>
        )}
        {isStreaming && (
          <span
            className={`streaming-cursor${showAngerStyle ? " anger-cursor" : ""}`}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );

  if (!isAssistant) {
    return (
      <div className="message-row user">
        {bubble}
      </div>
    );
  }

  return (
    <div className="message-row assistant">
      <span className="study-avatar" aria-hidden="true">C</span>
      <div className="assistant-message-wrap">
        {bubble}
      </div>
    </div>
  );
}

function SendIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 19V5M12 5L6 11M12 5L18 11"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type ChatMessageItem = {
  role: string;
  content: string;
  round_number: number | null;
  key: string;
  isStreaming?: boolean;
  isWaiting?: boolean;
};

const MAX_INTRO_LENGTH = 80;
const TYPEWRITER_DELAY_MS = 40;
const SLOW_PERIOD_PAUSE_MS = 1500;
const RESPONSE_PAUSE_MS = 5000;
const FINAL_PARAGRAPH_PAUSE_MS = 6000;
async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  }
}

export default function ChatPage() {
  const chatWindowRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const timingRef = useRef<ReplyTimingTracker | null>(null);
  const renderedLengthRef = useRef(0);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [isSupport, setIsSupport] = useState(() => loadSession()?.stance === "support");
  const [aiRoundCount, setAiRoundCount] = useState(0);
  const [maxRounds, setMaxRounds] = useState(5);
  const [chatFinished, setChatFinished] = useState(false);
  const [experimentFinished, setExperimentFinished] = useState(false);
  const [completionCode, setCompletionCode] = useState<string | null>(null);
  const [idCopied, setIdCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [latestAnimatedKey, setLatestAnimatedKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  usePageTracking("chat");

  useLayoutEffect(() => {
    const tracker = timingRef.current;
    const message = tracker && messages.find((item) => item.key === tracker.key);
    if (message && message.content.length > renderedLengthRef.current) {
      renderedLengthRef.current = message.content.length;
      tracker?.rendered();
    }
  }, [messages]);

  useEffect(() => {
    retryReplyTimings();
    const visibility = () => timingRef.current?.mark(document.hidden ? "hidden" : "visible");
    const leaving = () => timingRef.current?.mark("interrupted");
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", leaving);
    return () => {
      leaving();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", leaving);
    };
  }, []);

  const handleCopyCompletionId = useCallback(async () => {
    if (!completionCode) return;

    const copied = await copyTextToClipboard(completionCode);
    if (copied) {
      setIdCopied(true);
      void trackClick("chat", "copy-completion-id");
      window.setTimeout(() => setIdCopied(false), 2000);
    } else {
      setError("复制失败，请手动选择上方 ID 复制");
    }
  }, [completionCode]);

  useEffect(() => {
    const session = loadSession();
    if (!session) return;

    void api
      .getChatHistory(session.session_token)
      .then((history) => {
        setIsSupport(history.stance === "support");
        setAiRoundCount(history.ai_round_count);
        setChatFinished(history.chat_finished);
        setMessages(
          history.messages
            .filter(
              (item) => !(item.role === "assistant" && item.round_number === 0)
            )
            .map((item, index) => ({
              role: item.role,
              content: item.content,
              round_number: item.round_number,
              key: `${item.timestamp}-${index}`,
            }))
        );
      })
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));

    // 非关键配置和完成状态在后台补充，不阻塞聊天界面显示。
    void api.getConfig().then((config) => setMaxRounds(config.max_ai_rounds)).catch(() => {});
    void api
      .getSession(session.session_token)
      .then((sessionInfo) => {
        if (sessionInfo.completion_code) {
          setCompletionCode(sessionInfo.completion_code);
          const stored = loadSession();
          if (stored) {
            saveSession({ ...stored, completion_code: sessionInfo.completion_code });
          }
        }
        if (sessionInfo.experiment_finished) {
          setExperimentFinished(true);
        }
        setIsSupport(sessionInfo.stance === "support");
        if (sessionInfo.chat_finished) setChatFinished(true);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const el = chatWindowRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, sending, experimentFinished, completionCode]);

  useEffect(() => {
    autoResizeTextarea(textareaRef.current);
  }, [input]);

  useEffect(() => {
    if (loading || sending || chatFinished) return;
    textareaRef.current?.focus({ preventScroll: true });
  }, [loading, sending, chatFinished]);

  const handleInput = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(event.target.value);
    autoResizeTextarea(event.target);
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || sending || chatFinished) return;

    const session = loadSession();
    if (!session) return;
    const completingExperiment = aiRoundCount >= maxRounds;
    const nextRound = aiRoundCount + 1;
    const sentAt = performance.now();

    const hasUserMessages = messages.some((item) => item.role === "user");
    if (!hasUserMessages && trimmed.length > MAX_INTRO_LENGTH) {
      setError(`请输入不超过 ${MAX_INTRO_LENGTH} 个字`);
      return;
    }

    const optimisticUserKey = `u-pending-${Date.now()}`;
    const streamingAiKey = `a-stream-${Date.now()}`;
    let tracker: ReplyTimingTracker | null = null;
    if (!completingExperiment) {
      try {
        tracker = new ReplyTimingTracker(
          session.session_token, nextRound, streamingAiKey,
          session.reply_speed === "slow" ? RESPONSE_PAUSE_MS : 0, TYPEWRITER_DELAY_MS,
        );
      } catch (err) {
        console.error("无法初始化回复时间记录，本轮将不会记录时间", err);
      }
    }
    timingRef.current = tracker;
    renderedLengthRef.current = 0;
    let startedStream = false;
    let startedTyping = false;
    let typingPromise: Promise<void> = Promise.resolve();

    const appendAssistantTokens = (delta: string) => {
      setMessages((prev) =>
        prev.map((item) =>
          item.key === streamingAiKey
            ? {
                ...item,
                isStreaming: true,
                isWaiting: false,
                content: item.content + delta,
              }
            : item
        )
      );
    };

    const typeAssistantText = async (text: string) => {
      for (const char of Array.from(text)) {
        appendAssistantTokens(char);
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, TYPEWRITER_DELAY_MS + (
            session.reply_speed === "slow" && char === "。" ? SLOW_PERIOD_PAUSE_MS : 0
          ));
        });
      }
    };

    const pause = async (duration = RESPONSE_PAUSE_MS) => {
      tracker?.mark("pause_started");
      setMessages((prev) => prev.map((item) => item.key === streamingAiKey
        ? { ...item, isWaiting: true, isStreaming: false } : item));
      await new Promise<void>((resolve) => window.setTimeout(resolve, duration));
      tracker?.mark("pause_finished");
    };

    const typeReplyWithTiming = async (text: string) => {
      if (nextRound === maxRounds) {
        if (session.reply_speed === "fast") {
          await typeAssistantText(text);
          return;
        }
        const splitAt = text.indexOf("\n\n");
        const firstPart = splitAt >= 0 ? text.slice(0, splitAt) : text;
        const remaining = splitAt >= 0 ? text.slice(splitAt) : "";
        await pause(Math.max(0, RESPONSE_PAUSE_MS - (performance.now() - sentAt)));
        await typeAssistantText(firstPart);
        await pause(FINAL_PARAGRAPH_PAUSE_MS);
        if (remaining) await typeAssistantText(remaining);
        return;
      }
      if (!startedTyping && session.reply_speed === "slow") {
        await pause(Math.max(0, RESPONSE_PAUSE_MS - (performance.now() - sentAt)));
      }
      startedTyping = true;
      await typeAssistantText(text);
    };

    const finishStream = (payload: ChatStreamDonePayload) => {
      setAiRoundCount(payload.ai_round_count);
      setIsSupport(payload.stance === "support");
      setChatFinished(payload.chat_finished);
      if (payload.experiment_finished && payload.completion_code) {
        setExperimentFinished(true);
        setCompletionCode(payload.completion_code);
        saveSession({ ...session, completion_code: payload.completion_code });
      }

      if (!payload.ai_message?.content) {
        setMessages((prev) => prev.filter((item) => item.key !== streamingAiKey));
        return;
      }

      const finalKey = `a-${payload.ai_message.timestamp}`;
      setMessages((prev) =>
        prev.map((item) =>
          item.key === streamingAiKey
            ? {
                role: payload.ai_message!.role,
                content: payload.ai_message!.content,
                round_number: payload.ai_message!.round_number,
                key: payload.stance === "support" ? streamingAiKey : finalKey,
                isStreaming: false,
                isWaiting: false,
              }
            : item
        )
      );
      if (!startedStream) {
        setLatestAnimatedKey(payload.stance === "support" ? streamingAiKey : finalKey);
      }
    };

    setSending(true);
    setError("");
    setInput("");
    autoResizeTextarea(textareaRef.current);

    setMessages((prev) => [
      ...prev,
      {
        role: "user",
        content: trimmed,
        round_number: null,
        key: optimisticUserKey,
      },
      ...(completingExperiment ? [] : [{
        role: "assistant",
        content: "",
        round_number: null,
        key: streamingAiKey,
        isStreaming: false,
        isWaiting: true,
      }]),
    ]);

    try {
      await api.sendChatStream(session.session_token, trimmed, {
        onUserMessage: (userMessage) => {
          setMessages((prev) =>
            prev.map((item) =>
              item.key === optimisticUserKey
                ? {
                    role: userMessage.role,
                    content: userMessage.content,
                    round_number: userMessage.round_number,
                    key: `u-${userMessage.timestamp}`,
                  }
                : item
            )
          );
        },
        onToken: (delta) => {
          if (!startedStream) {
            startedStream = true;
            if (isSupport) {
              setLatestAnimatedKey(streamingAiKey);
            }
          }
          typingPromise = typingPromise.then(() => typeReplyWithTiming(delta));
        },
        onDone: async (payload) => {
          tracker?.mark("generation_finished");
          await typingPromise;
          tracker?.complete();
          finishStream(payload);
        },
        onError: (message) => {
          tracker?.mark("error");
          setError(message);
          setMessages((prev) => prev.filter((item) => item.key !== streamingAiKey));
        },
      });
    } catch (err) {
      tracker?.mark("error");
      setError(err instanceof Error ? err.message : "发送失败");
      setMessages((prev) =>
        prev.filter((item) => item.key !== optimisticUserKey && item.key !== streamingAiKey)
      );
    } finally {
      timingRef.current = null;
      setSending(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  };

  if (loading) {
    return (
      <section className="flow-page chat-page">
        <div className="chat-loading">聊天加载中...</div>
      </section>
    );
  }

  const hasUserMessages = messages.some((message) => message.role === "user");
  const isIntroPhase = !hasUserMessages && !chatFinished;
  const progress = (
    <div className="study-progress" aria-live="polite">
      <span>{aiRoundCount >= maxRounds ? "对话已完成" : `AI 回复进度：${aiRoundCount}/${maxRounds}`}</span>
    </div>
  );
  if (isIntroPhase) {
    return (
      <section className="flow-page chat-page chat-intro-page">
        {progress}
        <div className="chat-main">
        <div className="chat-intro">
          <span className="study-avatar study-avatar--intro" aria-hidden="true">C</span>
          <h1 className="chat-intro-title">请简要描述您和合作者发生矛盾的经过，以及您的感受</h1>
          <div className="chat-input-bar chat-intro-input-bar">
            <textarea
              ref={textareaRef}
              className="chat-textarea"
              value={input}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={MAX_INTRO_LENGTH}
              disabled={sending}
              aria-label="请简要描述你对这次矛盾的看法和感受"
            />
            <button
              type="button"
              className="chat-send-btn"
              onClick={() => void handleSend()}
              disabled={sending || !input.trim()}
              aria-label="发送"
            >
              <SendIcon />
            </button>
          </div>
          <p className="chat-intro-hint">
            {input.trim().length}/{MAX_INTRO_LENGTH} 字
          </p>
          {error && <p className="error-text">{error}</p>}
        </div>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="flow-page chat-page">
        {progress}
        <div className="chat-main">
        <div className="chat-window" ref={chatWindowRef}>
          {messages.map((message) => (
            <MessageBubble
              key={message.key}
              role={message.role}
              content={message.content}
              isSupport={isSupport}
              animate={message.key === latestAnimatedKey}
              isStreaming={message.isStreaming}
              isWaiting={message.isWaiting}
            />
          ))}
          {experimentFinished && completionCode && (
            <div className="message-row assistant">
              <span className="study-avatar" aria-hidden="true">C</span>
              <div className="assistant-message-wrap">
                <section className="chat-completion-card" aria-label="实验结束" aria-live="polite">
                  <h2>实验结束</h2>
                  <p>请复制机器人验证码并返回问卷。</p>
                  <p className="completion-code-value">{completionCode}</p>
                  <button type="button" className="btn-primary"
                    onClick={() => void handleCopyCompletionId()}>
                    {idCopied ? "已复制" : "复制验证码"}
                  </button>
                </section>
              </div>
            </div>
          )}
        </div>
        {error && <p className="error-text chat-error">{error}</p>}
        <div className="chat-composer">
          {chatFinished && (
            <p className="chat-input-hint chat-input-hint-muted" aria-live="polite">
              实验已结束
            </p>
          )}
          <div className="chat-input-bar">
            <textarea
              ref={textareaRef}
              className="chat-textarea"
              value={input}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              rows={1}
              disabled={chatFinished || sending}
              aria-label={chatFinished ? "聊天已结束" : "请输入你的问题"}
            />
            <button
              type="button"
              className="chat-send-btn"
              onClick={() => void handleSend()}
              disabled={chatFinished || sending || !input.trim()}
              aria-label="发送"
            >
              <SendIcon />
            </button>
          </div>
        </div>
        </div>
      </section>

    </>
  );
}
