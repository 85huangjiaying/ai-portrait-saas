"use client";

import { useCallback, useEffect, useState } from "react";

interface AdminUser {
  id: number;
  phone: string;
  credits: number;
  member_plan: string | null;
  member_until: string | null;
  generations: number;
  created_at: string;
}
interface AdminCode {
  code: string;
  plan: string;
  credits: number;
  used_by_phone: string | null;
  used_at: string | null;
  created_at: string;
}

const PLAN_LABEL: Record<string, string> = {
  single: "单次包 ¥9.9/5套",
  monthly: "月度会员 ¥19.9/20套",
  yearly: "年度会员 ¥128",
};

export default function AdminPage() {
  const [adminCode, setAdminCode] = useState("");
  const [authed, setAuthed] = useState(false);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [codes, setCodes] = useState<AdminCode[]>([]);
  const [plan, setPlan] = useState("monthly");
  const [count, setCount] = useState(5);
  const [newCodes, setNewCodes] = useState<string[]>([]);
  const [msg, setMsg] = useState("");

  const load = useCallback(async (code: string) => {
    const headers = { "x-admin-code": code };
    const [ur, cr] = await Promise.all([
      fetch("/api/admin/users", { headers }),
      fetch("/api/admin/codes", { headers }),
    ]);
    if (!ur.ok) {
      setMsg("管理码不对，或还没在 Railway 设置 ADMIN_CODE");
      return false;
    }
    const uj = await ur.json();
    const cj = await cr.json();
    setUsers(uj.data.users || []);
    setCodes(cj.data.codes || []);
    return true;
  }, []);

  useEffect(() => {
    const saved = window.sessionStorage.getItem("xz_admin_code") || "";
    if (saved) {
      setAdminCode(saved);
      void load(saved).then((ok) => setAuthed(ok));
    }
  }, [load]);

  async function login() {
    if (await load(adminCode)) {
      window.sessionStorage.setItem("xz_admin_code", adminCode);
      setAuthed(true);
      setMsg("");
    }
  }

  async function createCodes() {
    const r = await fetch("/api/admin/codes", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-code": adminCode },
      body: JSON.stringify({ plan, count }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) {
      setMsg(j?.error?.message || "生成失败");
      return;
    }
    setNewCodes(j.data.codes);
    void load(adminCode);
  }

  async function adjust(userId: number, delta: number) {
    await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-code": adminCode },
      body: JSON.stringify({ userId, delta }),
    });
    void load(adminCode);
  }

  const box: React.CSSProperties = {
    maxWidth: 860,
    margin: "0 auto",
    padding: "40px 20px 80px",
    color: "#e6e6e6",
    fontFamily: "system-ui, sans-serif",
  };
  const input: React.CSSProperties = {
    background: "rgba(255,255,255,.05)",
    border: "1px solid #333",
    borderRadius: 8,
    padding: "10px 12px",
    color: "#fff",
  };
  const btn: React.CSSProperties = {
    background: "#e6e6e6",
    color: "#222",
    border: 0,
    borderRadius: 8,
    padding: "10px 16px",
    cursor: "pointer",
  };

  if (!authed) {
    return (
      <main style={box}>
        <h1 style={{ fontSize: 24 }}>写真间 · 管理</h1>
        <p style={{ color: "#999" }}>输入管理码（Railway 变量 ADMIN_CODE 里你自己设的那个）。</p>
        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <input
            style={input}
            type="password"
            value={adminCode}
            onChange={(e) => setAdminCode(e.target.value)}
            placeholder="管理码"
          />
          <button style={btn} onClick={() => void login()}>
            进入
          </button>
        </div>
        {msg && <p style={{ color: "#ff6363" }}>{msg}</p>}
      </main>
    );
  }

  return (
    <main style={box}>
      <h1 style={{ fontSize: 24 }}>写真间 · 管理</h1>

      <h2 style={{ fontSize: 17, marginTop: 32 }}>生成兑换码</h2>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <select style={input} value={plan} onChange={(e) => setPlan(e.target.value)}>
          {Object.entries(PLAN_LABEL).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
        <input
          style={{ ...input, width: 80 }}
          type="number"
          min={1}
          max={50}
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        />
        <button style={btn} onClick={() => void createCodes()}>
          生成
        </button>
      </div>
      {newCodes.length > 0 && (
        <pre style={{ background: "#111", padding: 16, borderRadius: 10, lineHeight: 1.9 }}>
          {newCodes.join("\n")}
        </pre>
      )}
      {msg && <p style={{ color: "#ff6363" }}>{msg}</p>}

      <h2 style={{ fontSize: 17, marginTop: 36 }}>用户（{users.length}）</h2>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: "#999", textAlign: "left" }}>
            <th style={{ padding: 8 }}>手机号</th>
            <th>额度</th>
            <th>会员</th>
            <th>已生成</th>
            <th>注册时间</th>
            <th>调整</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} style={{ borderTop: "1px solid #262626" }}>
              <td style={{ padding: 8 }}>{u.phone}</td>
              <td>{u.credits}</td>
              <td>
                {u.member_plan
                  ? `${PLAN_LABEL[u.member_plan] || u.member_plan} · 至 ${String(u.member_until).slice(0, 10)}`
                  : "—"}
              </td>
              <td>{u.generations}</td>
              <td>{String(u.created_at).slice(0, 10)}</td>
              <td>
                <button style={{ ...btn, padding: "4px 10px" }} onClick={() => void adjust(u.id, 5)}>
                  +5
                </button>{" "}
                <button style={{ ...btn, padding: "4px 10px" }} onClick={() => void adjust(u.id, -1)}>
                  -1
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 style={{ fontSize: 17, marginTop: 36 }}>兑换码（最近 {codes.length}）</h2>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: "#999", textAlign: "left" }}>
            <th style={{ padding: 8 }}>兑换码</th>
            <th>套餐</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {codes.map((c) => (
            <tr key={c.code} style={{ borderTop: "1px solid #262626" }}>
              <td style={{ padding: 8, fontFamily: "monospace" }}>{c.code}</td>
              <td>{PLAN_LABEL[c.plan] || c.plan}</td>
              <td>{c.used_by_phone ? `已用 · ${c.used_by_phone}` : "未用"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
