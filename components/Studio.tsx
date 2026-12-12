"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from "react";
import type { StyleSummary } from "@/lib/types";

type Provider = "ark" | "mock";
type Status = "queued" | "running" | "done" | "failed" | "cancelled";
type Pack = "portrait" | "headshot";
type Beautify = "off" | "light" | "medium";

export interface HeadshotSummary {
  id: string;
  name: string;
  description: string;
  tags: string[];
  cover: string;
  aspectRatios: string[];
  estimatedSeconds: number;
}

interface UiStyle {
  id: string;
  name: string;
  subtitle: string;
  tags: string[];
  cover: string;
  estimatedSeconds: number;
  pack: Pack;
}

interface ResultItem {
  index: number;
  url: string;
  width?: number;
  height?: number;
  likeness?: number;
  best: boolean;
  model?: string;
}

interface TaskView {
  taskId: string;
  status: Status;
  stage: string;
  progress: number;
  completedCount: number;
  totalCount: number;
  results: ResultItem[];
  error: { code: string; message: string } | null;
  meta?: { durationMs: number; estimatedCostCny: number; provider: string; refined: boolean } | null;
}

interface AccountUser {
  phone: string;
  credits: number;
  memberPlan: string | null;
  memberUntil: string | null;
  isMember: boolean;
}

interface HistoryItem {
  id: string;
  styleId: string;
  name: string;
  cover: string;
  time: number;
  results: ResultItem[];
  pack?: Pack;
}

const ASPECTS = [
  { value: "3:4", label: "3:4 朋友圈" },
  { value: "1:1", label: "1:1 头像" },
  { value: "9:16", label: "9:16 Story" },
] as const;

const IDENTITIES = [
  { value: "natural", label: "自然" },
  { value: "standard", label: "标准" },
  { value: "strict", label: "严格" },
] as const;

const HS_ASPECTS = [
  { value: "3:4", label: "3:4" },
  { value: "4:5", label: "4:5" },
  { value: "9:16", label: "9:16" },
  { value: "1:1", label: "1:1" },
  { value: "4:3", label: "4:3" },
  { value: "16:9", label: "16:9" },
] as const;

const BEAUTIFY_OPTIONS = [
  { value: "off", label: "原图" },
  { value: "light", label: "轻修" },
  { value: "medium", label: "精修" },
] as const;

const BEAUTIFY_LABEL: Record<Beautify, string> = {
  off: "纯还原",
  light: "轻美颜",
  medium: "精致美颜",
};

/**
 * 生成前把照片压到长边 ≤1600px 的 JPEG。
 * 原因：无服务器平台（如 Vercel）单请求体上限 4.5MB，
 * 原图 data URL 最大可达 13MB；预览仍用原图，不受影响。
 */
function downscalePhoto(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxSide = 1600;
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      if (scale >= 1 && dataUrl.startsWith("data:image/jpeg")) {
        resolve(dataUrl);
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function Studio({
  styles,
  headshotStyles,
}: {
  styles: StyleSummary[];
  headshotStyles: HeadshotSummary[];
}) {
  const [pack, setPack] = useState<Pack>("portrait");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoHint, setPhotoHint] = useState<{ tone: "idle" | "good" | "warn"; text: string }>({
    tone: "idle",
    text: "先上传一张照片，我们就可以开始了",
  });
  const [styleId, setStyleId] = useState<string | null>(null);
  const [aspect, setAspect] = useState<string>("3:4");
  const [identity, setIdentity] = useState<string>("standard");
  const [hsAspect, setHsAspect] = useState<string>("3:4");
  const [hsBeautify, setHsBeautify] = useState<Beautify>("light");
  const [hsNotes, setHsNotes] = useState<string>("");
  const [user, setUser] = useState<AccountUser | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginPhone, setLoginPhone] = useState("");
  const [loginCode, setLoginCode] = useState("");
  const [codeCountdown, setCodeCountdown] = useState(0);
  const [redeemInput, setRedeemInput] = useState("");
  const credits = user?.credits ?? 0;
  const [task, setTask] = useState<TaskView | null>(null);
  const [generating, setGenerating] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [provider, setProvider] = useState<Provider | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [resultStyleId, setResultStyleId] = useState<string | null>(null);
  const [resultPack, setResultPack] = useState<Pack>("portrait");
  const [taskPack, setTaskPack] = useState<Pack>("portrait");

  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const toastRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const portraitUi: UiStyle[] = styles.map((s) => ({
    id: s.id,
    name: s.name,
    subtitle: s.subtitle,
    tags: s.tags,
    cover: s.cover,
    estimatedSeconds: s.estimatedSeconds,
    pack: "portrait",
  }));

  const headshotUi: UiStyle[] = headshotStyles.map((s) => ({
    id: s.id,
    name: s.name,
    subtitle: s.description,
    tags: s.tags,
    cover: s.cover,
    estimatedSeconds: s.estimatedSeconds,
    pack: "headshot",
  }));

  const uiStyles = pack === "portrait" ? portraitUi : headshotUi;
  const allUiStyles = [...portraitUi, ...headshotUi];
  const selectedStyle = uiStyles.find((s) => s.id === styleId) || null;
  const resultStyle = allUiStyles.find((s) => s.id === resultStyleId) || null;
  const resultLabel = resultPack === "headshot" ? "职业照" : "写真";

  /* ---------- init ---------- */
  useEffect(() => {
    void refreshAccount();

    fetch("/api/health")
      .then((r) => r.json())
      .then((j) => {
        if (j?.ok) setProvider(j.data.provider as Provider);
      })
      .catch(() => setProvider(null));

    return () => {
      if (toastRef.current) clearTimeout(toastRef.current);
    };
  }, []);

  useEffect(() => {
    if (codeCountdown <= 0) return;
    const t = setTimeout(() => setCodeCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [codeCountdown]);

  async function refreshAccount() {
    try {
      const r = await fetch("/api/auth/me");
      const j = await r.json();
      const u = (j?.data?.user as AccountUser | null) || null;
      setUser(u);
      if (u) {
        const hr = await fetch("/api/history");
        const hj = await hr.json();
        const rows = (hj?.data?.history || []) as Array<Record<string, unknown>>;
        setHistory(
          rows.map((row) => ({
            id: String(row.id),
            styleId: String(row.style_id),
            name: String(row.style_name || ""),
            cover: ((row.results as ResultItem[]) || [])[0]?.url || "",
            time: Number(row.time) || Date.now(),
            results: (row.results as ResultItem[]) || [],
            pack: (row.pack as Pack) || "portrait",
          })),
        );
      }
    } catch {
      /* ignore */
    }
  }

  async function sendLoginCode() {
    if (!/^1[3-9]\d{9}$/.test(loginPhone.trim())) {
      toast("请输入正确的 11 位手机号");
      return;
    }
    const r = await fetch("/api/auth/send-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: loginPhone.trim() }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) {
      toast(j?.error?.message || "验证码发送失败");
      return;
    }
    setCodeCountdown(60);
    toast(j.data.devCode ? `测试验证码 ${j.data.devCode}` : "验证码已发送");
  }

  async function submitLogin() {
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: loginPhone.trim(), code: loginCode.trim() }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) {
      toast(j?.error?.message || "登录失败");
      return;
    }
    setUser(j.data.user as AccountUser);
    setLoginOpen(false);
    setLoginCode("");
    toast("登录成功");
    void refreshAccount();
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    setUser(null);
    setHistory([]);
    toast("已退出登录");
  }

  async function submitRedeem() {
    if (!user) {
      setPaywallOpen(false);
      setLoginOpen(true);
      return;
    }
    const r = await fetch("/api/redeem", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: redeemInput.trim() }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) {
      toast(j?.error?.message || "兑换失败");
      return;
    }
    setRedeemInput("");
    setPaywallOpen(false);
    toast(`${j.data.planName}已到账，当前 ${j.data.credits} 次额度`);
    void refreshAccount();
  }
  useEffect(() => {
    if (!overlayOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOverlayOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [overlayOpen]);

  function toast(text: string) {
    setToastMsg(text);
    if (toastRef.current) clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToastMsg(null), 2400);
  }

  /* ---------- upload ---------- */
  function handleFile(file: File) {
    const okTypes = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
    if (!okTypes.includes(file.type)) {
      toast("支持 JPG / PNG / WEBP，换一张试试");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast("图片超过 10MB，建议压缩后上传");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      const img = new Image();
      img.onload = () => {
        if (Math.min(img.width, img.height) < 512) {
          toast("分辨率偏低，建议换一张清晰的正面照");
          return;
        }
        setPhoto(url);
        const ratio = img.width / img.height;
        if (Math.min(img.width, img.height) < 800 || ratio < 0.5 || ratio > 2) {
          setPhotoHint({
            tone: "warn",
            text: "这张可以用，但建议换一张更清晰、更正面的照片，效果会更好",
          });
        } else {
          setPhotoHint({ tone: "good", text: "这张照片很清晰 ✓ 可以开始了" });
        }
      };
      img.onerror = () => toast("这张图无法预览，建议导出成 JPG 后重新上传");
      img.src = url;
    };
    reader.readAsDataURL(file);
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  /* ---------- generation ---------- */
  function selectStyle(id: string) {
    if (generating) return;
    setStyleId(id);
  }

  function switchPack(next: Pack) {
    if (generating || next === pack) return;
    setPack(next);
    setStyleId(null);
  }

  async function startGeneration() {
    if (generating) return;
    if (!photo) {
      toast("先上传一张照片");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (!styleId) {
      toast("先选一个风格");
      return;
    }
    if (!user) {
      setLoginOpen(true);
      return;
    }
    if (credits <= 0) {
      setPaywallOpen(true);
      return;
    }

    const startRes = await fetch("/api/generation/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pack, styleId }),
    });
    const startJson = await startRes.json().catch(() => null);
    if (!startRes.ok || !startJson?.ok) {
      if (startRes.status === 401) setLoginOpen(true);
      else if (startRes.status === 402) setPaywallOpen(true);
      else toast(startJson?.error?.message || "暂时无法开始生成");
      void refreshAccount();
      return;
    }
    const generationId = startJson.data.generationId as string;
    setUser((u) => (u ? { ...u, credits: startJson.data.credits as number } : u));

    setGenerating(true);
    setOverlayOpen(false);

    const currentPack = pack;
    const totalCount = currentPack === "headshot" ? 3 : 4;
    const taskId = `local_${Date.now()}`;
    const startedAt = Date.now();
    const controller = new AbortController();
    abortRef.current = controller;
    setTaskPack(currentPack);
    setTask({
      taskId,
      status: "running",
      stage: "generating",
      progress: 4,
      completedCount: 0,
      totalCount,
      results: [],
      error: null,
      meta: null,
    });

    window.setTimeout(() => {
      document.getElementById("darkroom")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);

    const image = await downscalePhoto(photo);
    const results: ResultItem[] = [];
    const errors: string[] = [];
    let unitCostCny = 0;
    let providerName = "";

    const applyProgress = () => {
      const sorted = [...results].sort((a, b) => a.index - b.index);
      setTask((t) =>
        t && t.taskId === taskId
          ? {
              ...t,
              status: "running",
              stage: "generating",
              progress: Math.min(95, 4 + Math.round((sorted.length / totalCount) * 90)),
              completedCount: sorted.length,
              results: sorted,
            }
          : t,
      );
    };

    const fetchOne = async (index: number) => {
      const endpoint =
        currentPack === "headshot" ? "/api/headshot/generate-one" : "/api/generate-one";
      const payload =
        currentPack === "headshot"
          ? {
              styleId,
              image,
              aspectRatio: hsAspect,
              beautify: hsBeautify,
              notes: hsNotes.trim(),
              index,
              count: totalCount,
              mirror: false,
              consent: true,
              generationId,
            }
          : {
              styleId,
              image,
              aspectRatio: aspect,
              identityStrength: identity,
              keepHairColor: true,
              keepGlasses: true,
              index,
              consent: true,
              generationId,
            };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error?.message || "生成失败，稍后再试");
      }
      const d = json.data as ResultItem & { unitCostCny?: number; provider?: string };
      unitCostCny = d.unitCostCny ?? unitCostCny;
      providerName = d.provider ?? providerName;
      results.push({
        index: d.index,
        url: d.url,
        width: d.width,
        height: d.height,
        likeness: d.likeness,
        best: false,
        model: d.model,
      });
      applyProgress();
    };

    try {
      if (currentPack === "headshot") {
        // 原 Skill 要求同一风格内串行生成
        for (let i = 0; i < totalCount; i++) {
          if (controller.signal.aborted) break;
          try {
            await fetchOne(i);
          } catch (e) {
            if (controller.signal.aborted) break;
            errors.push((e as Error).message);
          }
        }
      } else {
        const settled = await Promise.allSettled(
          Array.from({ length: totalCount }, (_, i) => fetchOne(i)),
        );
        for (const s of settled) {
          if (s.status === "rejected" && !controller.signal.aborted) {
            errors.push((s.reason as Error).message);
          }
        }
      }
    } catch {
      /* fetchOne 内部已处理单张失败 */
    }

    if (controller.signal.aborted) return; // cancelGeneration 已处理状态与提示

    setGenerating(false);

    if (results.length === 0) {
      void fetch("/api/generation/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ generationId }),
      }).then(() => refreshAccount());
      setTask((t) =>
        t && t.taskId === taskId
          ? {
              ...t,
              status: "failed",
              stage: "failed",
              error: { code: "UPSTREAM_FAILED", message: errors[0] || "这次没生成成功" },
            }
          : t,
      );
      toast(errors[0] || "这次没生成成功，换个风格再试");
      return;
    }

    const sorted = [...results].sort((a, b) => a.index - b.index);
    const bestIdx = sorted.reduce(
      (acc, cur, idx) => ((cur.likeness ?? 0) > (sorted[acc].likeness ?? 0) ? idx : acc),
      0,
    );
    sorted.forEach((r, i) => (r.best = i === bestIdx));

    const doneTask: TaskView = {
      taskId,
      status: "done",
      stage: "done",
      progress: 100,
      completedCount: sorted.length,
      totalCount,
      results: sorted,
      error: null,
      meta: {
        durationMs: Date.now() - startedAt,
        estimatedCostCny: Number((sorted.length * unitCostCny).toFixed(2)),
        provider: providerName,
        refined: false,
      },
    };
    setTask(doneTask);
    setResultStyleId(styleId);
    setResultPack(currentPack);
    saveHistory(doneTask, taskId, currentPack);
    void fetch("/api/generation/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        generationId,
        styleName: allUiStyles.find((x) => x.id === styleId && x.pack === currentPack)?.name || "",
        results: sorted,
      }),
    }).then(() => refreshAccount());
    setTimeout(() => setOverlayOpen(true), 500);
  }

  function cancelGeneration() {
    if (!task || !generating) return;
    abortRef.current?.abort();
    setGenerating(false);
    setTask((t) => (t ? { ...t, status: "cancelled", stage: "failed", progress: 0 } : t));
    toast("已取消，额度未扣除");
  }

  /* ---------- history ---------- */
  function saveHistory(data: TaskView, taskId: string, packAtSubmit: Pack) {
    const style = allUiStyles.find((s) => s.id === styleId && s.pack === packAtSubmit);
    if (!style) return;
    const item: HistoryItem = {
      id: taskId,
      styleId: style.id,
      name: style.name,
      cover: data.results[0]?.url || style.cover,
      time: Date.now(),
      results: data.results,
      pack: packAtSubmit,
    };
    setHistory((prev) => [item, ...prev].slice(0, 20));
  }

  function openHistory(item: HistoryItem) {
    const style = allUiStyles.find((s) => s.id === item.styleId && s.pack === (item.pack || "portrait"));
    if (!style) {
      toast("这个风格已经下架了");
      return;
    }
    setPack(style.pack);
    setStyleId(item.styleId);
    setResultStyleId(item.styleId);
    setResultPack(style.pack);
    setTask({
      taskId: item.id,
      status: "done",
      stage: "done",
      progress: 100,
      completedCount: item.results.length,
      totalCount: item.results.length,
      results: item.results,
      error: null,
      meta: null,
    });
    setOverlayOpen(true);
  }

  /* ---------- download ---------- */
  function downloadOne(url: string, name: string, index: number) {
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name}_0${index + 1}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function downloadAll() {
    if (!task) return;
    const name = resultStyle?.name || resultLabel;
    task.results.forEach((r, i) => setTimeout(() => downloadOne(r.url, name, r.index ?? i), i * 320));
    toast(`正在下载 ${task.results.length} 张`);
  }

  const busy = generating;
  const canGenerate = Boolean(photo && styleId) && !busy;
  const statusText = !task
    ? "正在排队"
    : task.status === "queued"
      ? "正在排队"
      : task.status === "done"
        ? "好了，看看效果"
        : task.status === "cancelled"
          ? "已取消"
          : task.status === "failed"
            ? "这次没生成成功"
            : task.stage === "refining"
              ? "正在做最后的质感精修"
              : taskPack === "portrait"
                ? `${task.totalCount} 张并行生成中 · 已完成 ${task.completedCount} / ${task.totalCount}`
                : `正在生成第 ${Math.min(task.completedCount + 1, task.totalCount)} / ${task.totalCount} 张`;

  return (
    <>
      {provider === "mock" && (
        <div className="mode-banner">
          当前为 <strong>演示模式</strong>：未配置 ARK_API_KEY，出图使用预置样张。填入 Key 后自动切换真实链路。
        </div>
      )}

      <header className="nav">
        <div className="brand">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-name">写真间</span>
          <span className="brand-en">AI Portrait Studio</span>
        </div>
        <div className="nav-right">
          {user ? (
            <>
              <span className="user-phone">{user.phone}</span>
              <span className={`credits ${credits <= 1 ? "low" : ""}`}>
                <b>{credits}</b> 次额度
              </span>
              <button className="nav-link" onClick={() => void logout()}>
                退出
              </button>
            </>
          ) : (
            <button className="nav-link" onClick={() => setLoginOpen(true)}>
              登录
            </button>
          )}
          <button className="nav-link" onClick={() => setPaywallOpen(true)}>
            定价
          </button>
        </div>
      </header>

      <main>
        {/* HERO */}
        <section className="hero wrap">
          <div className="hero-fx" aria-hidden="true">
            <span className="fx-glow" />
            <span className="fx-bar" />
          </div>
          <div className="hero-grid">
            <div>
              <div className="eyebrow">
                {pack === "portrait" ? "2026 秋冬 · 节日写真系列" : "EXEC HEADSHOT · 11 风格 · 3 档美颜"}
              </div>
              {pack === "portrait" ? (
                <h1>
                  一张自拍，
                  <br />
                  拍完<em>这个秋冬</em>。
                </h1>
              ) : (
                <h1>
                  一张自拍，
                  <br />
                  拍成<em>职业照</em>。
                </h1>
              )}
              <p className="lead">
                {pack === "portrait"
                  ? "上传一张正面照，选一个风格，几分钟拿到一组能直接发出去的写真。不用化妆，不用约档期，也不用等出片。"
                  : "上传一张生活照，选一个风格与美颜档位，几分钟拿到影棚级职业照。着装、背景、光线由风格决定，脸还是你自己的。"}
              </p>
              <div className="trust">
                <span><i />仅用于本次生成</span>
                <span><i />24 小时自动删除</span>
                <span><i />不用于模型训练</span>
              </div>
              <div className="hero-spec">
                {pack === "portrait" ? (
                  <>
                    <span>1368 × 1824</span>
                    <span>4 张 / 套</span>
                    <span>约 60 秒 / 张</span>
                    <span>gpt-image-2.5</span>
                  </>
                ) : (
                  <>
                    <span>11 种风格</span>
                    <span>3 档美颜</span>
                    <span>6 种比例</span>
                    <span>exec-headshot skill</span>
                  </>
                )}
              </div>

              <div className="pack-switch" role="tablist" aria-label="风格包">
                <button
                  role="tab"
                  aria-selected={pack === "portrait"}
                  className={pack === "portrait" ? "on" : ""}
                  onClick={() => switchPack("portrait")}
                >
                  节日写真<span>{portraitUi.length}</span>
                </button>
                <button
                  role="tab"
                  aria-selected={pack === "headshot"}
                  className={pack === "headshot" ? "on" : ""}
                  onClick={() => switchPack("headshot")}
                >
                  职业照<span>{headshotUi.length}</span>
                </button>
              </div>
            </div>

            <div>
              <div
                className={`upload-card ${dragging ? "dragover" : ""}`}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
              >
                {photo ? (
                  <div className="up-preview">
                    <img src={photo} alt="你的照片" />
                    <span className="up-note">参考图已就绪</span>
                    <span className="up-replace">重新上传</span>
                  </div>
                ) : (
                  <>
                    <div className="up-icon">
                      <svg viewBox="0 0 24 24">
                        <path d="M12 16V4m0 0l-4 4m4-4l4 4" />
                        <path d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
                      </svg>
                    </div>
                    <div className="up-title">把照片拖到这里</div>
                    <div className="up-sub">
                      或点击选择
                      <br />
                      支持 JPG / PNG / WEBP，不超过 10MB
                      <br />
                      建议正脸、无遮挡、光线均匀
                    </div>
                  </>
                )}
              </div>
              <div className={`up-hint ${photoHint.tone}`}>{photoHint.text}</div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
        </section>

        {/* STYLES */}
        <section className="section wrap">
          <div className="section-head">
            <div>
              <div className="section-title">
                {pack === "portrait" ? "这个季节，拍这几种" : "你的下一张职业照"}
                <small>
                  {pack === "portrait"
                    ? `${portraitUi.length} STYLES · 由 SKILLS 目录驱动`
                    : `${headshotUi.length} STYLES · EXEC-HEADSHOT SKILL`}
                </small>
              </div>
            </div>
            <div className="section-desc">
              {pack === "portrait"
                ? "每个风格对应一套独立的拍摄方案：场景、妆造、光线、镜头，都由它自己的提示词决定。"
                : "11 套风格来自 exec-headshot Skill：苹果高管、美式深蓝、韩式证件照……每一套都锁死脸型与五官，只换着装、背景和光。"}
            </div>
          </div>

          {uiStyles.length === 0 ? (
            <div className="empty">
              {pack === "portrait"
                ? "skills 目录里还没有启用中的风格。新建一个文件夹就能自动上架。"
                : "exec-headshot 的 styles 目录里没有读到风格，检查 EXEC_HEADSHOT_DIR 配置。"}
            </div>
          ) : (
            <div className={`style-grid ${pack === "headshot" ? "headshot-grid" : ""}`}>
              {uiStyles.map((s, i) => (
                <article
                  key={s.id}
                  className={`style-card ${styleId === s.id ? "selected" : ""}`}
                  onClick={() => selectStyle(s.id)}
                >
                  <div className="style-media">
                    <img src={s.cover} alt={s.name} loading={i < 2 ? "eager" : "lazy"} />
                    <span className="style-num">NO.{String(i + 1).padStart(2, "0")}</span>
                    <span className="style-check">
                      <svg viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" /></svg>
                    </span>
                  </div>
                  <div className="style-body">
                    <div className="style-name">{s.name}</div>
                    <div className="style-sub">{s.subtitle}</div>
                    <div className="style-foot">
                      <span className="tag">{s.tags.join(" · ")}</span>
                      <span className="style-time">约 60s</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* DARKROOM */}
        <section className={`wrap darkroom ${task && (busy || task.status === "done") ? "show" : ""}`} id="darkroom">
          <div className="dr-head">
            <div className="dr-title">
              <span className="pulse" />
              <span>{statusText}</span>
              {busy && (
                <button
                  onClick={cancelGeneration}
                  style={{ padding: "7px 16px", fontSize: 12, marginLeft: 12 }}
                  className="btn-ghost"
                >
                  取消
                </button>
              )}
            </div>
            <div className="dr-pct">{task?.progress ?? 0}%</div>
          </div>

          <div className="shots">
            {Array.from({ length: task?.totalCount ?? (taskPack === "headshot" ? 3 : 4) }).map((_, i) => {
              const r = task?.results.find((x) => x.index === i);
              return (
                <div className={`shot ${r ? "filled" : ""}`} key={i}>
                  {!r && <div className="shimmer" />}
                  {r && <img src={r.url} alt={`画面 ${i + 1}`} />}
                  <span className="shot-tag">FRAME 0{i + 1}</span>
                </div>
              );
            })}
          </div>

          <div className="prog-rail">
            <div className="prog-fill" style={{ width: `${task?.progress ?? 0}%` }} />
          </div>
          {task?.meta && (
            <div style={{ marginTop: 12, fontSize: 11.5, color: "var(--ink-3)" }}>
              用时 {(task.meta.durationMs / 1000).toFixed(1)} 秒 · 预估成本 ¥{task.meta.estimatedCostCny} ·
              provider: {task.meta.provider}
              {task.meta.refined ? " · 已精修" : ""}
            </div>
          )}
        </section>

        {/* HISTORY */}
        {history.length > 0 && (
          <section className="section history wrap">
            <div className="section-head">
              <div>
                <div className="section-title">
                  你的作品
                  <small>最近 {history.length} 组 · 存在你的账号里</small>
                </div>
              </div>
              <div className="section-desc">只存在这台设备上，不会上传到服务器。</div>
            </div>
            <div className="hist-grid">
              {history.slice(0, 8).map((item) => (
                <div className="hist-card" key={item.id} onClick={() => openHistory(item)}>
                  <img src={item.cover} alt={item.name} loading="lazy" />
                  <div className="hist-info">
                    <span className="hist-name">{item.name}</span>
                    <span className="hist-time">{formatTime(item.time)}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer>
        <div className="foot-inner">
          <div>
            <div className="foot-brand"><i aria-hidden="true" />写真间 · AI Portrait Studio</div>
            <div className="foot-note">
              本站所有写真均由 AI 生成，已按规范添加标识。请勿用于伪造他人身份或虚假宣传。
              <br />
              上传即表示你已获得照片本人授权，原图将在 24 小时内自动删除。
            </div>
            <div className="foot-meta">
              <span>v0.1.6</span>
              <span>gpt-image-2.5</span>
              <span>{styles.length} skills loaded</span>
              <span>macOS / web</span>
            </div>
          </div>
          <div className="foot-links">
            <span>用户协议</span>
            <span>隐私政策</span>
            <span>生成规范</span>
          </div>
        </div>
      </footer>

      {/* ACTION BAR */}
      <div className={`actionbar ${styleId || photo ? "show" : ""}`}>
        <div className={`actionbar-inner ${pack === "headshot" ? "dense" : ""}`}>
          <div className="ab-style">
            {selectedStyle ? (
              <img className="ab-thumb" src={selectedStyle.cover} alt={selectedStyle.name} />
            ) : (
              <div className="ab-thumb-empty">未选</div>
            )}
            <div>
              <div className="ab-name">{selectedStyle?.name || "还没选风格"}</div>
              <div className="ab-meta">{selectedStyle?.subtitle || "挑一个，看看效果"}</div>
            </div>
          </div>

          {pack === "headshot" ? (
            <>
              <div className="chips">
                <span className="chip-label">比例</span>
                {HS_ASPECTS.map((a) => (
                  <button
                    key={a.value}
                    className={`chip ${hsAspect === a.value ? "on" : ""}`}
                    onClick={() => !busy && setHsAspect(a.value)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>

              <div className="chips">
                <span className="chip-label">美颜</span>
                {BEAUTIFY_OPTIONS.map((b) => (
                  <button
                    key={b.value}
                    className={`chip ${hsBeautify === b.value ? "on" : ""}`}
                    onClick={() => !busy && setHsBeautify(b.value)}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <input
                className="ab-notes"
                value={hsNotes}
                maxLength={60}
                disabled={busy}
                placeholder="底色、去眼镜…（选填）"
                onChange={(e) => setHsNotes(e.target.value)}
              />
            </>
          ) : (
            <>
              <div className="chips">
                <span className="chip-label">画幅</span>
                {ASPECTS.map((a) => (
                  <button
                    key={a.value}
                    className={`chip ${aspect === a.value ? "on" : ""}`}
                    onClick={() => !busy && setAspect(a.value)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>

              <div className="chips">
                <span className="chip-label">保脸</span>
                {IDENTITIES.map((it) => (
                  <button
                    key={it.value}
                    className={`chip ${identity === it.value ? "on" : ""}`}
                    onClick={() => !busy && setIdentity(it.value)}
                  >
                    {it.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="ab-spacer" />
          <div className="ab-cost">
            {pack === "headshot" ? "3 张 / 次 · 约 3–4 分钟" : "一套 4 张 · 约 4–5 分钟"}
            <br />
            消耗 1 次额度
          </div>
          <button className="btn-primary" disabled={!canGenerate} onClick={startGeneration}>
            {busy
              ? "生成中"
              : !user
                ? "登录后开始生成"
                : credits > 0
                  ? "开始生成"
                  : "额度用完，去开通"}
            {!busy && (
              <svg viewBox="0 0 24 24"><path d="M5 12h14m0 0l-6-6m6 6l-6 6" /></svg>
            )}
          </button>
        </div>
      </div>

      {/* RESULT OVERLAY */}
      <div className={`overlay ${overlayOpen ? "show" : ""}`}>
        <div className="ov-head">
          <div>
            <div className="ov-title">{resultStyle?.name || "生成完成"}</div>
            <div className="ov-sub">
              {task?.results.length || 0} 张 · 2K · {resultPack === "headshot" ? hsAspect : aspect}
              {resultPack === "headshot" ? ` · ${BEAUTIFY_LABEL[hsBeautify]}` : ""} · 已添加 AI 标识
            </div>
          </div>
          <button className="ov-close" onClick={() => setOverlayOpen(false)} aria-label="关闭">
            <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <div className="ov-body">
          <div className={`result-grid ${resultPack === "headshot" ? "three" : ""}`}>
            {task?.results.map((r) => (
              <div className="result-item" key={r.index}>
                <img src={r.url} alt={`${resultStyle?.name || resultLabel} ${r.index + 1}`} />
                {resultPack === "headshot" ? (
                  r.best ? <span className="ri-badge ri-best">推荐</span> : null
                ) : (
                  <span className={`ri-badge ${r.best ? "ri-best" : ""}`}>
                    {r.best ? "这张最像你 · " : ""}
                    相似度 {r.likeness}%{r.likeness === undefined ? "" : "（估算）"}
                  </span>
                )}
                <div className="ri-foot">
                  <span>
                    {r.width || 1536} × {r.height || 2048} · JPEG
                    {r.model ? ` · ${r.model}` : ""}
                  </span>
                  <span
                    className="ri-dl"
                    onClick={() => downloadOne(r.url, resultStyle?.name || resultLabel, r.index)}
                  >
                    下载
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="compliance">AI 生成内容 · 已按《人工智能生成合成内容标识办法》添加标识</div>
        </div>

        <div className="ov-actions">
          <div className="ov-actions-inner">
            <button className="btn-primary" onClick={downloadAll}>
              下载全部
              <svg viewBox="0 0 24 24">
                <path d="M12 3v12m0 0l-4-4m4 4l4-4" />
                <path d="M4 19a2 2 0 002 2h12a2 2 0 002-2" />
              </svg>
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                setOverlayOpen(false);
                setTimeout(() => {
                  if (credits <= 0) setPaywallOpen(true);
                  else void startGeneration();
                }, 220);
              }}
            >
              再来一组
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                setOverlayOpen(false);
                setTimeout(() => window.scrollTo({ top: 300, behavior: "smooth" }), 120);
              }}
            >
              换个风格
            </button>
            <div className="ab-spacer" />
            <div className="ab-cost">满意的话，分享给朋友看看</div>
          </div>
        </div>
      </div>

      {/* PAYWALL */}
      <div className={`modal ${paywallOpen ? "show" : ""}`} onClick={(e) => e.target === e.currentTarget && setPaywallOpen(false)}>
        <div className="modal-card">
          <button className="modal-close" onClick={() => setPaywallOpen(false)} aria-label="关闭">
            <svg viewBox="0 0 24 24" width="14" height="14" stroke="#9A9188" strokeWidth="1.8" fill="none">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <div className="modal-kicker">Free credits used</div>
          <div className="modal-title">选个套餐继续拍</div>
          <div className="modal-desc">免费额度包含 3 套写真。继续拍，选一个适合自己的方式。</div>
          <div className="plans">
            <div className="plan">
              <div className="plan-name">单次包</div>
              <div className="plan-price">¥9.9<small> / 5 套</small></div>
              <div className="plan-note">30 天有效<br />适合节日临时用</div>
            </div>
            <div className="plan best">
              <div className="plan-badge">最多人买</div>
              <div className="plan-name">月度会员</div>
              <div className="plan-price">¥19.9<small> / 月</small></div>
              <div className="plan-note">首月 ¥9.9<br />每月 20 套 · 无水印</div>
            </div>
            <div className="plan">
              <div className="plan-name">年度会员</div>
              <div className="plan-price">¥128<small> / 年</small></div>
              <div className="plan-note">每月 20 套<br />2K 原图 + 优先队列</div>
            </div>
          </div>
          <div className="redeem-box">
            <div className="redeem-title">已有兑换码</div>
            <div className="redeem-desc">
              添加客服微信购买套餐，付款后会发你兑换码，在这里填入即可到账。
            </div>
            <div className="auth-row">
              <input
                className="auth-input"
                value={redeemInput}
                onChange={(e) => setRedeemInput(e.target.value.toUpperCase())}
                placeholder="XZ-XXXX-XXXX"
              />
              <button className="auth-send" onClick={() => void submitRedeem()}>
                兑换
              </button>
            </div>
          </div>
          <div className="modal-foot">
            注册即送 3 套免费额度。未消耗额度 7 天内可联系客服退款。
          </div>
        </div>
      </div>

      {/* LOGIN */}
      <div className={`modal ${loginOpen ? "show" : ""}`} onClick={(e) => e.target === e.currentTarget && setLoginOpen(false)}>
        <div className="modal-card" style={{ maxWidth: 420 }}>
          <button className="modal-close" onClick={() => setLoginOpen(false)} aria-label="关闭">
            <svg viewBox="0 0 24 24" width="14" height="14" stroke="#9A9188" strokeWidth="1.8" fill="none">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <div className="modal-kicker">Phone login</div>
          <div className="modal-title">手机号登录</div>
          <div className="modal-desc">未注册的手机号将自动创建账号，并送 3 套免费额度。</div>
          <div className="auth-form">
            <input
              className="auth-input"
              value={loginPhone}
              onChange={(e) => setLoginPhone(e.target.value.replace(/\D/g, "").slice(0, 11))}
              placeholder="11 位手机号"
              inputMode="numeric"
            />
            <div className="auth-row">
              <input
                className="auth-input"
                value={loginCode}
                onChange={(e) => setLoginCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6 位验证码"
                inputMode="numeric"
              />
              <button
                className="auth-send"
                disabled={codeCountdown > 0}
                onClick={() => void sendLoginCode()}
              >
                {codeCountdown > 0 ? `${codeCountdown}s 后重发` : "获取验证码"}
              </button>
            </div>
            <button className="btn-primary auth-submit" onClick={() => void submitLogin()}>
              登录
            </button>
          </div>
        </div>
      </div>

      <div className={`toast ${toastMsg ? "show" : ""}`}>{toastMsg}</div>
    </>
  );
}
