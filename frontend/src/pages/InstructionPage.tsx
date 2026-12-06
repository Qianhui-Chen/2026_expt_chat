import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { api, clearSession, saveSession } from "../api";

export default function InstructionPage() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    clearSession();
  }, []);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = code.trim();
    if (!/^[1-4]$/.test(normalized) || submitting) {
      setError("请输入问卷中呈现的数字 1、2、3 或 4");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const session = await api.startSession(normalized);
      saveSession(session);
      navigate("/experiment-info");
    } catch (err) {
      setError(err instanceof Error ? err.message : "无法开始实验");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="login-page">
      <div className="login-stack">
        <p className="login-welcome">Welcome!</p>
        <h1 className="login-title">请输入刚刚问卷中的随机数</h1>

        <form className="login-form" onSubmit={(event) => void handleSubmit(event)}>
          <input
            className="login-input"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              setError("");
            }}
            maxLength={1}
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            disabled={submitting}
            aria-label="请输入刚刚问卷中的随机数"
          />
          <button
            type="submit"
            className="btn-primary btn-login"
            disabled={submitting || !code.trim()}
          >
            {submitting ? "进入中..." : "进入对话"}
          </button>
        </form>

        {error && <p className="error-text">{error}</p>}
      </div>
    </section>
  );
}
