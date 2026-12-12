/**
 * 账号 / 积分 / 套餐核心逻辑。
 * 登录：邮箱 + 邮件验证码，会话 token 只存哈希，cookie httpOnly。
 */
import { createHash, randomBytes, randomInt } from "crypto";
import { query } from "./db";

export interface User {
  id: number;
  phone: string;
  credits: number;
  member_plan: string | null;
  member_until: string | null;
  last_refill_at: string | null;
  created_at: string;
}

export const PLANS = {
  single: { name: "单次包", priceCny: 9.9, credits: 5, memberDays: 0 },
  monthly: { name: "月度会员", priceCny: 19.9, credits: 20, memberDays: 30 },
  yearly: { name: "年度会员", priceCny: 128, credits: 20, memberDays: 365 },
} as const;
export type PlanId = keyof typeof PLANS;

export const SIGNUP_CREDITS = 3;
export const SESSION_COOKIE = "xz_session";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export const maskEmail = (e: string) => {
  const [name, domain] = e.split("@");
  return `${name.slice(0, 2)}***@${domain || ""}`;
};

/* ---------------- 验证码 ---------------- */

export async function issueOtp(phone: string): Promise<{ code: string } | { error: string }> {
  const rows = await query<{ last_sent_at: string; sent_count: number; sent_day: string }>(
    "SELECT last_sent_at, sent_count, sent_day::text AS sent_day FROM otp_codes WHERE phone=$1",
    [phone],
  );
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (rows[0]) {
    if (now - new Date(rows[0].last_sent_at).getTime() < 60_000) {
      return { error: "发得太频繁了，等 1 分钟再试" };
    }
    if (rows[0].sent_day === today && rows[0].sent_count >= 10) {
      return { error: "今天验证码发太多次了，明天再试" };
    }
  }
  const code = String(randomInt(100000, 1000000));
  const sameDay = rows[0]?.sent_day === today;
  await query(
    `INSERT INTO otp_codes (phone, code_hash, expires_at, attempts, sent_count, sent_day, last_sent_at)
     VALUES ($1,$2, now() + interval '5 minutes', 0, 1, CURRENT_DATE, now())
     ON CONFLICT (phone) DO UPDATE SET
       code_hash=EXCLUDED.code_hash,
       expires_at=EXCLUDED.expires_at,
       attempts=0,
       sent_count=CASE WHEN $3 THEN otp_codes.sent_count+1 ELSE 1 END,
       sent_day=CURRENT_DATE,
       last_sent_at=now()`,
    [phone, sha256(`${phone}:${code}`), sameDay],
  );
  return { code };
}

export async function verifyOtp(phone: string, code: string): Promise<boolean> {
  const rows = await query<{ code_hash: string; expires_at: string; attempts: number }>(
    "SELECT code_hash, expires_at, attempts FROM otp_codes WHERE phone=$1",
    [phone],
  );
  const row = rows[0];
  if (!row) return false;
  if (new Date(row.expires_at).getTime() < Date.now()) return false;
  if (row.attempts >= 5) return false;
  if (row.code_hash !== sha256(`${phone}:${code}`)) {
    await query("UPDATE otp_codes SET attempts=attempts+1 WHERE phone=$1", [phone]);
    return false;
  }
  await query("DELETE FROM otp_codes WHERE phone=$1", [phone]);
  return true;
}

/* ---------------- 用户与会话 ---------------- */

export async function getOrCreateUser(phone: string): Promise<User> {
  const existing = await query<User>("SELECT * FROM users WHERE phone=$1", [phone]);
  if (existing[0]) return refillIfDue(existing[0]);
  const created = await query<User>(
    "INSERT INTO users (phone, credits) VALUES ($1,$2) RETURNING *",
    [phone, SIGNUP_CREDITS],
  );
  await query("INSERT INTO credit_ledger (user_id, delta, reason) VALUES ($1,$2,'signup')", [
    created[0].id,
    SIGNUP_CREDITS,
  ]);
  return created[0];
}

/** 会员每月 20 套：距上次发放满 30 天且会员未过期时补发 */
export async function refillIfDue(user: User): Promise<User> {
  if (!user.member_until || !user.last_refill_at) return user;
  const now = Date.now();
  if (new Date(user.member_until).getTime() < now) return user;
  if (now - new Date(user.last_refill_at).getTime() < 30 * 24 * 3600 * 1000) return user;
  const rows = await query<User>(
    "UPDATE users SET credits=credits+20, last_refill_at=now() WHERE id=$1 RETURNING *",
    [user.id],
  );
  await query("INSERT INTO credit_ledger (user_id, delta, reason) VALUES ($1,20,'member_refill')", [
    user.id,
  ]);
  return rows[0];
}

export async function createSession(userId: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2, now() + interval '30 days')",
    [sha256(token), userId],
  );
  return token;
}

export async function userFromToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const rows = await query<User>(
    `SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.token_hash=$1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  return rows[0] ? refillIfDue(rows[0]) : null;
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (token) await query("DELETE FROM sessions WHERE token_hash=$1", [sha256(token)]);
}

export function publicUser(u: User) {
  return {
    phone: maskEmail(u.phone),
    credits: u.credits,
    memberPlan: u.member_plan,
    memberUntil: u.member_until,
    isMember: Boolean(u.member_until && new Date(u.member_until).getTime() > Date.now()),
  };
}

/* ---------------- 积分与生成 ---------------- */

/** 原子扣 1 次额度并登记一次生成；额度不足返回 null */
export async function startGeneration(
  user: User,
  pack: string,
  styleId: string,
): Promise<{ generationId: string; credits: number } | null> {
  const rows = await query<{ credits: number }>(
    "UPDATE users SET credits=credits-1 WHERE id=$1 AND credits>0 RETURNING credits",
    [user.id],
  );
  if (!rows[0]) return null;
  const generationId = `gen_${Date.now()}_${randomBytes(6).toString("hex")}`;
  await query(
    "INSERT INTO generations (id, user_id, pack, style_id) VALUES ($1,$2,$3,$4)",
    [generationId, user.id, pack, styleId],
  );
  await query("INSERT INTO credit_ledger (user_id, delta, reason) VALUES ($1,-1,'generation')", [
    user.id,
  ]);
  return { generationId, credits: rows[0].credits };
}

/** 生成全失败时退回额度（同一 generation 只退一次） */
export async function refundGeneration(userId: number, generationId: string): Promise<number | null> {
  const rows = await query<{ id: string }>(
    "UPDATE generations SET status='refunded' WHERE id=$1 AND user_id=$2 AND status='started' RETURNING id",
    [generationId, userId],
  );
  if (!rows[0]) return null;
  const u = await query<{ credits: number }>(
    "UPDATE users SET credits=credits+1 WHERE id=$1 RETURNING credits",
    [userId],
  );
  await query("INSERT INTO credit_ledger (user_id, delta, reason) VALUES ($1,1,'refund')", [userId]);
  return u[0]?.credits ?? null;
}

export async function assertGeneration(userId: number, generationId: unknown): Promise<boolean> {
  if (typeof generationId !== "string" || !generationId) return false;
  const rows = await query(
    `SELECT id FROM generations WHERE id=$1 AND user_id=$2 AND status='started'
     AND created_at > now() - interval '30 minutes'`,
    [generationId, userId],
  );
  return rows.length > 0;
}

/* ---------------- 兑换码 ---------------- */

export function makeRedeemCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const part = () =>
    Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join("");
  return `XZ-${part()}-${part()}`;
}

export async function redeemCode(
  user: User,
  code: string,
): Promise<{ credits: number; plan: string } | { error: string }> {
  const rows = await query<{ plan: string; credits: number; member_days: number }>(
    "UPDATE redeem_codes SET used_by=$1, used_at=now() WHERE code=$2 AND used_by IS NULL RETURNING plan, credits, member_days",
    [user.id, code.trim().toUpperCase()],
  );
  if (!rows[0]) return { error: "兑换码不存在或已被使用" };
  const { plan, credits, member_days } = rows[0];
  const updated = await query<{ credits: number }>(
    `UPDATE users SET credits=credits+$2,
       member_plan=CASE WHEN $3>0 THEN $4 ELSE member_plan END,
       member_until=CASE WHEN $3>0 THEN GREATEST(COALESCE(member_until, now()), now()) + ($3 || ' days')::interval ELSE member_until END,
       last_refill_at=CASE WHEN $3>0 THEN now() ELSE last_refill_at END
     WHERE id=$1 RETURNING credits`,
    [user.id, credits, member_days, plan],
  );
  await query("INSERT INTO credit_ledger (user_id, delta, reason) VALUES ($1,$2,$3)", [
    user.id,
    credits,
    `redeem:${plan}`,
  ]);
  return { credits: updated[0].credits, plan };
}
