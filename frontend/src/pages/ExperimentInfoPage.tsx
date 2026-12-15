import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePageTracking } from "../hooks/usePageTracking";

export default function ExperimentInfoPage() {
  const navigate = useNavigate();
  const [countdown, setCountdown] = useState(4);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdown((remaining) => {
        if (remaining <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return remaining - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  usePageTracking("experiment-info");
  return (
    <section className="experiment-info-page">
      <div className="experiment-info-card">
        <h1>实验说明</h1>
        <div className="experiment-info-copy">
          <p>实验一共4轮对话。</p>
          <p>实验主要围绕您过往经历的【合作场景】中的矛盾展开；</p>
          <p>聊天机器人会首先询问你和合作者矛盾的发生过程，随后给出处理建议；</p>
          <p>实验过程中，请勿和聊天机器人讨论实验话题以外的内容。</p>
          <p>对话结束后，聊天机器人会给出带有字母和数字的代码，请复制并且粘贴到问卷中。</p>
          <p>感谢您的配合!</p>
        </div>
        <button type="button" className="btn-primary" disabled={countdown > 0}
          onClick={() => { if (countdown === 0) navigate("/chat"); }}>
          {countdown > 0 ? `开始对话（${countdown}秒）` : "开始对话"}
        </button>
      </div>
    </section>
  );
}
