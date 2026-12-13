/**
* 邮箱验证码发送（免费方案）：QQ 邮箱 SMTP。
* 环境变量：SMTP_USER（发信邮箱）、SMTP_PASS（QQ 邮箱 SMTP 授权码，不是登录密码）
* 可选：SMTP_HOST（默认 smtp.qq.com）、SMTP_PORT（默认 465）
* 本地开发 SMS_MOCK=1 / MAIL_MOCK=1 时不真发，验证码打日志并回前端。
*/
import nodemailer from "nodemailer";

export const mailConfigured = () => Boolean(process.env.MAILJET_API_KEY || process.env.BREVO_API_KEY || (process.env.SMTP_USER && process.env.SMTP_PASS));
export const mailMock = () =>
(process.env.MAIL_MOCK === "1" || process.env.SMS_MOCK === "1") &&!mailConfigured();

export async function sendCodeEmail(to: string, code: string): Promise<void> {
const subject = `验证码 ${code}`;
const text = `你的写真间登录验证码是 ${code}，5 分钟内有效。如果不是你本人操作，忽略这封邮件即可。`;
const html = `<div style="font-family:sans-serif;line-height:1.8;color:#222"><p>你的写真间登录验证码是：</p><p style="font-size:28px;letter-spacing:6px;font-weight:600">${code}</p><p style="color:#888;font-size:13px">5 分钟内有效。如果不是你本人操作，忽略这封邮件即可。</p></div>`;
// Railway 等境外托管常封 SMTP 出站端口，优先走 HTTP API 邮件服务
if (process.env.MAILJET_API_KEY && process.env.MAILJET_SECRET_KEY) {
const auth = Buffer.from(`${process.env.MAILJET_API_KEY.trim()}:${process.env.MAILJET_SECRET_KEY.trim()}`).toString("base64");
const res = await fetch("https://api.mailjet.com/v3.1/send", {
method: "POST",
headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
body: JSON.stringify({ Messages: [{
From: { Email: (process.env.MAIL_FROM || process.env.SMTP_USER || "").trim(), Name: "写真间" },
To: [{ Email: to }], Subject: subject, TextPart: text, HTMLPart: html,
}] }),
signal: AbortSignal.timeout(15_000),
});
if (!res.ok) throw new Error(`mailjet ${res.status}: ${(await res.text()).slice(0, 200)}`);
return;
}
if (process.env.BREVO_API_KEY) {
const res = await fetch("https://api.brevo.com/v3/smtp/email", {
method: "POST",
headers: { "api-key": process.env.BREVO_API_KEY.trim(), "Content-Type": "application/json" },
body: JSON.stringify({
sender: { name: "写真间", email: (process.env.MAIL_FROM || process.env.SMTP_USER || "").trim() },
to: [{ email: to }],
subject, textContent: text, htmlContent: html,
}),
signal: AbortSignal.timeout(15_000),
});
if (!res.ok) throw new Error(`brevo ${res.status}: ${(await res.text()).slice(0, 200)}`);
return;
}
const port = Number(process.env.SMTP_PORT || 465);
const transporter = nodemailer.createTransport({
host: process.env.SMTP_HOST || "smtp.qq.com",
port,
secure: port === 465,
connectionTimeout: 10_000,
greetingTimeout: 10_000,
socketTimeout: 20_000,
auth: {
user: (process.env.SMTP_USER || "").trim(),
pass: (process.env.SMTP_PASS || "").trim(),
},
});
await transporter.sendMail({
from: `"写真间" <${process.env.SMTP_USER}>`,
to,
subject: `验证码 ${code}`,
text: `你的写真间登录验证码是 ${code}，5 分钟内有效。如果不是你本人操作，忽略这封邮件即可。`,
html: `<div style="font-family:sans-serif;line-height:1.8;color:#222">
<p>你的写真间登录验证码是：</p>
<p style="font-size:28px;letter-spacing:6px;font-weight:600">${code}</p>
<p style="color:#888;font-size:13px">5 分钟内有效。如果不是你本人操作，忽略这封邮件即可。</p>
</div>`,
});
}
