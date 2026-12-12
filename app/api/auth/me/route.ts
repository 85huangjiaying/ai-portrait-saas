import type { NextRequest } from "next/server";
import { publicUser, SESSION_COOKIE, userFromToken } from "@/lib/accounts";
import { ok } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await userFromToken(request.cookies.get(SESSION_COOKIE)?.value);
  return ok({ user: user ? publicUser(user) : null });
}
