import type { NextRequest } from "next/server";
import { isPhone, issueOtp } from "@/lib/accounts";
import { fail, ok } from "@/lib/http";
import { aliyunSendCode, smsConfigured, smsMock } from "@/lib/sms";
import { query } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { phone?: string };
  const phone = String(body.phone || "").trim();
  if (!isPhone(phone)) return fail(400, "INVALID_PHONE", "请输入正确的 11 位手机号");

  const issued = await issueOtp(phone);
  if ("error" in issued) return fail(429, "TOO_FREQUENT", issued.error);

  if (smsConfigured()) {
    // 验证码由阿里云生成核验，本站只做频控登记
    await query("UPDATE otp_codes SET code_hash='aliyun' WHERE phone=$1", [phone]);
    const sent = await aliyunSendCode(phone);
    if (!sent.ok) return fail(502, "SMS_FAILED", sent.message || "短信发送失败，稍后再试");
    return ok({ sent: true });
  }
  if (smsMock()) {
    console.log(`[sms-mock] ${phone} 验证码 ${issued.code}`);
    return ok({ sent: true, devCode: issued.code });
  }
  return fail(503, "SMS_NOT_CONFIGURED", "短信服务还没开通，请联系客服");
}
