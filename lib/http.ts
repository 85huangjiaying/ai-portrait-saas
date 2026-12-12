import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, userFromToken, type User } from "./accounts";

export const ok = (data: unknown) => NextResponse.json({ ok: true, data });

export const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ ok: false, error: { code, message } }, { status });

export async function requireUser(
  request: NextRequest,
): Promise<{ user: User } | { response: NextResponse }> {
  const user = await userFromToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (!user) return { response: fail(401, "LOGIN_REQUIRED", "请先登录") };
  return { user };
}

export function requireAdmin(request: NextRequest): boolean {
  const code = process.env.ADMIN_CODE;
  return Boolean(code) && request.headers.get("x-admin-code") === code;
}
