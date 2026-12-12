/**
 * 短信验证码发送。
 * - 配置了阿里云号码认证（短信认证）时走阿里云：验证码由阿里云生成与核验，
 *   个人实名即可开通，使用平台预置签名/模板。
 *   环境变量：ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET /
 *             ALIYUN_SMS_SIGN_NAME / ALIYUN_SMS_TEMPLATE_CODE
 * - 本地开发 SMS_MOCK=1 时不发真短信，验证码打日志并回给前端方便测试。
 */
import { createHmac, randomUUID } from "crypto";

export const smsConfigured = () =>
  Boolean(
    process.env.ALIYUN_ACCESS_KEY_ID &&
      process.env.ALIYUN_ACCESS_KEY_SECRET &&
      process.env.ALIYUN_SMS_SIGN_NAME &&
      process.env.ALIYUN_SMS_TEMPLATE_CODE,
  );

export const smsMock = () => process.env.SMS_MOCK === "1" && !smsConfigured();

const enc = (s: string) =>
  encodeURIComponent(s).replace(/\+/g, "%20").replace(/\*/g, "%2A").replace(/%7E/g, "~");

async function aliyunRpc(action: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const all: Record<string, string> = {
    Action: action,
    Version: "2017-05-25",
    Format: "JSON",
    AccessKeyId: process.env.ALIYUN_ACCESS_KEY_ID || "",
    SignatureMethod: "HMAC-SHA1",
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    SignatureVersion: "1.0",
    SignatureNonce: randomUUID(),
    ...params,
  };
  const canonical = Object.keys(all)
    .sort()
    .map((k) => `${enc(k)}=${enc(all[k])}`)
    .join("&");
  const stringToSign = `POST&${enc("/")}&${enc(canonical)}`;
  const signature = createHmac("sha1", `${process.env.ALIYUN_ACCESS_KEY_SECRET}&`)
    .update(stringToSign)
    .digest("base64");
  const body = new URLSearchParams({ ...all, Signature: signature });
  const res = await fetch("https://dypnsapi.aliyuncs.com/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

/** 通过阿里云发送验证码（码由阿里云生成） */
export async function aliyunSendCode(phone: string): Promise<{ ok: boolean; message?: string }> {
  const r = await aliyunRpc("SendSmsVerifyCode", {
    PhoneNumber: phone,
    SignName: process.env.ALIYUN_SMS_SIGN_NAME || "",
    TemplateCode: process.env.ALIYUN_SMS_TEMPLATE_CODE || "",
    TemplateParam: JSON.stringify({ code: "##code##", min: "5" }),
    CodeLength: "6",
    ValidTime: "300",
    Interval: "60",
  });
  if (r.Code === "OK" || r.Success === true) return { ok: true };
  return { ok: false, message: String(r.Message || r.Code || "短信发送失败") };
}

/** 通过阿里云核验验证码 */
export async function aliyunCheckCode(phone: string, code: string): Promise<boolean> {
  const r = await aliyunRpc("CheckSmsVerifyCode", { PhoneNumber: phone, VerifyCode: code });
  const model = r.Model as { VerifyResult?: string } | undefined;
  return model?.VerifyResult === "PASS";
}
