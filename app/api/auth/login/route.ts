import { NextResponse, type NextRequest } from "next/server";
import {
  createSession,
  getOrCreateUser,
  isEmail,
  publicUser,
  SESSION_COOKIE,
  verifyOtp,
} from "@/lib/accounts";
import { fail } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { email?: string; code?: string };
  const email = String(body.email || "").trim().toLowerCase();
  const code = String(body.code || "").trim();
  if (!isEmail(email)) return fail(400, "INVALID_EMAIL", "请输入正确的邮箱地址");
  if (!/^\d{6}$/.test(code)) return fail(400, "INVALID_CODE", "请输入 6 位验证码");

  const passed = await verifyOtp(email, code);
  if (!passed) return fail(400, "CODE_MISMATCH", "验证码不对或已过期，重新获取试试");

  const user = await getOrCreateUser(email);
  const token = await createSession(user.id);
  const res = NextResponse.json({ ok: true, data: { user: publicUser(user) } });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.headers.get("x-forwarded-proto") === "https",
    path: "/",
    maxAge: 30 * 24 * 3600,
  });
  return res;
}
