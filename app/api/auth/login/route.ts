import { NextResponse, type NextRequest } from "next/server";
import {
  createSession,
  getOrCreateUser,
  isPhone,
  publicUser,
  SESSION_COOKIE,
  verifyOtp,
} from "@/lib/accounts";
import { query } from "@/lib/db";
import { fail } from "@/lib/http";
import { aliyunCheckCode, smsConfigured } from "@/lib/sms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { phone?: string; code?: string };
  const phone = String(body.phone || "").trim();
  const code = String(body.code || "").trim();
  if (!isPhone(phone)) return fail(400, "INVALID_PHONE", "请输入正确的 11 位手机号");
  if (!/^\d{6}$/.test(code)) return fail(400, "INVALID_CODE", "请输入 6 位验证码");

  let passed = false;
  if (smsConfigured()) {
    const rows = await query<{ code_hash: string }>(
      "SELECT code_hash FROM otp_codes WHERE phone=$1",
      [phone],
    );
    if (rows[0]?.code_hash === "aliyun") {
      passed = await aliyunCheckCode(phone, code);
      if (passed) await query("DELETE FROM otp_codes WHERE phone=$1", [phone]);
    }
  } else {
    passed = await verifyOtp(phone, code);
  }
  if (!passed) return fail(400, "CODE_MISMATCH", "验证码不对或已过期，重新获取试试");

  const user = await getOrCreateUser(phone);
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
