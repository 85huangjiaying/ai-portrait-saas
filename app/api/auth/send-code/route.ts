import type { NextRequest } from "next/server";
import { isEmail, issueOtp } from "@/lib/accounts";
import { fail, ok } from "@/lib/http";
import { mailConfigured, mailMock, sendCodeEmail } from "@/lib/mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = String(body.email || "").trim().toLowerCase();
  if (!isEmail(email)) return fail(400, "INVALID_EMAIL", "请输入正确的邮箱地址");

  const issued = await issueOtp(email);
  if ("error" in issued) return fail(429, "TOO_FREQUENT", issued.error);

  if (mailMock()) {
    console.log(`[mail-mock] ${email} 验证码 ${issued.code}`);
    return ok({ sent: true, devCode: issued.code });
  }
  if (!mailConfigured()) return fail(503, "MAIL_NOT_CONFIGURED", "邮件服务还没开通，请联系客服");
  try {
    await sendCodeEmail(email, issued.code);
  } catch (e) {
    console.error("[mail] send failed", e);
    return fail(502, "MAIL_FAILED", "验证码邮件发送失败，稍后再试");
  }
  return ok({ sent: true });
}
