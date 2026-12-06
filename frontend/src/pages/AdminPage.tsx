import { useCallback, useEffect, useState } from "react";
import {
  adminApi,
  clearAdminToken,
  loadAdminToken,
  type AdminTableData,
} from "../api";

const TABLE_LABELS: Record<string, string> = {
  user_sessions: "被试会话",
  click_events: "点击事件",
  page_events: "页面停留",
  chat_messages: "聊天记录",
  reply_timings: "回复时延",
};

interface TableSummary {
  count: number;
}

export default function AdminPage() {
  const [password, setPassword] = useState("");
  const [authed, setAuthed] = useState(false);
  const [tables, setTables] = useState<Record<string, TableSummary> | null>(null);
  const [activeTable, setActiveTable] = useState<string>("user_sessions");
  const [tableData, setTableData] = useState<AdminTableData | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const PAGE_SIZE = 50;

  const loadTables = useCallback(async () => {
    const data = await adminApi.listTables();
    setTables(data.tables);
    setLastUpdated(new Date());
  }, []);

  const loadTable = useCallback(async (table: string, off: number) => {
    const data = await adminApi.readTable(table, PAGE_SIZE, off);
    setTableData(data);
    setActiveTable(table);
    setOffset(off);
  }, []);

  const initialize = useCallback(async () => {
    if (!loadAdminToken()) {
      setAuthed(false);
      return;
    }
    try {
      await loadTables();
      await loadTable("user_sessions", 0);
      setAuthed(true);
    } catch (err) {
      setAuthed(false);
    }
  }, [loadTables, loadTable]);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await adminApi.login(password);
      await loadTables();
      await loadTable("user_sessions", 0);
      setAuthed(true);
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setBusy(false);
    }
  };

  const handleSelectTable = (table: string) => {
    void loadTable(table, 0);
  };

  const handleLogout = () => {
    clearAdminToken();
    setAuthed(false);
    setTables(null);
    setTableData(null);
  };

  const handleDownload = (table: string) => {
    void adminApi.download(`/api/admin/export/${table}`);
  };

  const handleDownloadAll = () => {
    void adminApi.download("/api/admin/export-all");
  };

  if (!authed) {
    return (
      <div style={loginShellStyle}>
        <form onSubmit={handleLogin} style={loginCardStyle}>
          <h1 style={titleStyle}>实验数据管理</h1>
          <p style={subtitleStyle}>输入管理员密码查看与下载实验数据</p>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="管理员密码"
            autoFocus
            style={inputStyle}
          />
          {error && <p style={errorStyle}>{error}</p>}
          <button type="submit" disabled={busy} style={buttonStyle}>
            {busy ? "登录中…" : "登录"}
          </button>
        </form>
      </div>
    );
  }

  const tableNames = tables ? Object.keys(tables) : [];
  const activeCount = tableData?.total ?? 0;

  return (
    <div style={shellStyle}>
      <header style={headerStyle}>
        <h1 style={headerTitleStyle}>愤怒实验 · 数据管理</h1>
        <div style={headerActionsStyle}>
          <button onClick={handleDownloadAll} style={primaryButtonStyle}>
            下载全部（ZIP）
          </button>
          <button onClick={handleLogout} style={ghostButtonStyle}>
            退出登录
          </button>
        </div>
      </header>

      <section style={summaryRowStyle}>
        {tableNames.map((name) => (
          <button
            key={name}
            onClick={() => handleSelectTable(name)}
            style={
              activeTable === name
                ? { ...summaryCardStyle, ...summaryCardActive }
                : summaryCardStyle
            }
          >
            <span style={summaryLabelStyle}>{TABLE_LABELS[name] ?? name}</span>
            <span style={summaryCountStyle}>{tables?.[name]?.count ?? 0}</span>
          </button>
        ))}
        {lastUpdated && (
          <span style={updatedStyle}>更新于 {lastUpdated.toLocaleTimeString()}</span>
        )}
      </section>

      <main style={tablePanelStyle}>
        <div style={tableHeaderRowStyle}>
          <h2 style={tableTitleStyle}>
            {TABLE_LABELS[activeTable] ?? activeTable}
            <span style={totalStyle}>共 {activeCount} 条</span>
          </h2>
          <button onClick={() => handleDownload(activeTable)} style={downloadButtonStyle}>
            下载本表 CSV
          </button>
        </div>

        {tableData && tableData.rows.length > 0 ? (
          <div style={tableScrollStyle}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  {tableData.columns.map((col) => (
                    <th key={col} style={thStyle}>
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableData.rows.map((row, index) => (
                  <tr key={index}>
                    {tableData.columns.map((col) => (
                      <td key={col} style={tdStyle}>
                        {formatCell(row[col])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={emptyStyle}>暂无数据</p>
        )}

        <div style={paginationStyle}>
          <button
            onClick={() => handleSelectTable(activeTable)}
            disabled={offset === 0}
            style={pageButtonStyle}
          >
            刷新
          </button>
          <button
            onClick={() => void loadTable(activeTable, 0)}
            disabled={offset === 0}
            style={pageButtonStyle}
          >
            上一页
          </button>
          <span style={pageInfoStyle}>
            {activeCount === 0
              ? "0 / 0"
              : `${offset + 1} - ${Math.min(offset + PAGE_SIZE, activeCount)}`}
          </span>
          <button
            onClick={() => void loadTable(activeTable, offset + PAGE_SIZE)}
            disabled={offset + PAGE_SIZE >= activeCount}
            style={pageButtonStyle}
          >
            下一页
          </button>
        </div>
      </main>

      <footer style={footerStyle}>
        数据存放于 Coze 平台托管 PostgreSQL，仅管理员可见。
      </footer>
    </div>
  );
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/* ---------- 页面样式（与管理页独立，不污染实验页） ---------- */

const loginShellStyle: React.CSSProperties = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "#f4f7f5",
  fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
};

const loginCardStyle: React.CSSProperties = {
  width: 360,
  padding: "40px 32px",
  background: "#ffffff",
  borderRadius: 16,
  boxShadow: "0 8px 32px rgba(0,0,0,0.08)",
  display: "flex",
  flexDirection: "column",
  gap: 14,
};

const titleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 22,
  color: "#1a2b23",
};

const subtitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 14,
  color: "#6c7872",
};

const inputStyle: React.CSSProperties = {
  padding: "10px 14px",
  fontSize: 15,
  borderRadius: 8,
  border: "1px solid rgba(0,0,0,0.25)",
  outline: "none",
};

const buttonStyle: React.CSSProperties = {
  padding: "11px 0",
  fontSize: 15,
  fontWeight: 600,
  color: "#fff",
  background: "#2d705e",
  border: "none",
  borderRadius: 8,
  cursor: "pointer",
};

const errorStyle: React.CSSProperties = {
  margin: 0,
  color: "#c0392b",
  fontSize: 14,
};

const shellStyle: React.CSSProperties = {
  minHeight: "100vh",
  background: "#f4f7f5",
  fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  padding: "0 32px 32px",
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "20px 0",
  borderBottom: "1px solid rgba(0,0,0,0.08)",
};

const headerTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 22,
  color: "#1a2b23",
};

const headerActionsStyle: React.CSSProperties = {
  display: "flex",
  gap: 10,
};

const primaryButtonStyle: React.CSSProperties = {
  padding: "9px 18px",
  fontSize: 14,
  fontWeight: 600,
  color: "#fff",
  background: "#2d705e",
  border: "none",
  borderRadius: 8,
  cursor: "pointer",
};

const ghostButtonStyle: React.CSSProperties = {
  padding: "9px 18px",
  fontSize: 14,
  color: "#2d705e",
  background: "transparent",
  border: "1px solid rgba(45,112,94,0.5)",
  borderRadius: 8,
  cursor: "pointer",
};

const summaryRowStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 12,
  alignItems: "center",
  padding: "20px 0",
};

const summaryCardStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: 4,
  minWidth: 130,
  padding: "14px 18px",
  background: "#ffffff",
  border: "1px solid rgba(0,0,0,0.08)",
  borderRadius: 10,
  cursor: "pointer",
  textAlign: "left",
};

const summaryCardActive: React.CSSProperties = {
  border: "2px solid #2d705e",
  background: "#eef7f2",
};

const summaryLabelStyle: React.CSSProperties = {
  fontSize: 13,
  color: "#6c7872",
};

const summaryCountStyle: React.CSSProperties = {
  fontSize: 24,
  fontWeight: 700,
  color: "#1a2b23",
};

const updatedStyle: React.CSSProperties = {
  marginLeft: "auto",
  fontSize: 12,
  color: "#9aa6a0",
};

const tablePanelStyle: React.CSSProperties = {
  background: "#ffffff",
  borderRadius: 12,
  boxShadow: "0 2px 12px rgba(0,0,0,0.05)",
  overflow: "hidden",
};

const tableHeaderRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "14px 20px",
  borderBottom: "1px solid rgba(0,0,0,0.08)",
};

const tableTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 17,
  color: "#1a2b23",
  display: "flex",
  alignItems: "center",
  gap: 12,
};

const totalStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 400,
  color: "#6c7872",
};

const downloadButtonStyle: React.CSSProperties = {
  padding: "8px 16px",
  fontSize: 14,
  color: "#2d705e",
  background: "transparent",
  border: "1px solid rgba(45,112,94,0.5)",
  borderRadius: 8,
  cursor: "pointer",
};

const tableScrollStyle: React.CSSProperties = {
  overflowX: "auto",
  maxHeight: "60vh",
  overflowY: "auto",
};

const tableStyle: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: 13,
};

const thStyle: React.CSSProperties = {
  position: "sticky",
  top: 0,
  padding: "10px 12px",
  background: "#f8faf9",
  color: "#4a5650",
  textAlign: "left",
  fontWeight: 600,
  whiteSpace: "nowrap",
  borderBottom: "1px solid rgba(0,0,0,0.08)",
};

const tdStyle: React.CSSProperties = {
  padding: "8px 12px",
  color: "#2b3a33",
  borderBottom: "1px solid rgba(0,0,0,0.05)",
  maxWidth: 320,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const emptyStyle: React.CSSProperties = {
  padding: "40px 20px",
  textAlign: "center",
  color: "#9aa6a0",
  margin: 0,
};

const paginationStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: 10,
  padding: "12px 20px",
  borderTop: "1px solid rgba(0,0,0,0.08)",
};

const pageButtonStyle: React.CSSProperties = {
  padding: "7px 14px",
  fontSize: 13,
  color: "#2d705e",
  background: "#fff",
  border: "1px solid rgba(45,112,94,0.4)",
  borderRadius: 6,
  cursor: "pointer",
};

const pageInfoStyle: React.CSSProperties = {
  fontSize: 13,
  color: "#4a5650",
};

const footerStyle: React.CSSProperties = {
  paddingTop: 18,
  fontSize: 12,
  color: "#9aa6a0",
  textAlign: "center",
};