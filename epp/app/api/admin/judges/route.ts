import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createApprovedJudge } from "@/lib/accounts";
import { hashPassword } from "@/lib/password";
import { openSession, SESSION_COOKIE } from "@/lib/session";
import { updateAccounts } from "@/lib/store";

export const runtime = "nodejs";

async function requireAdmin() {
  const session = await openSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session || session.role !== "admin") return null;
  return session;
}

export async function POST(request: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Sign in as an admin." }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    name?: string;
    email?: string;
    password?: string;
  } | null;
  const email = body?.email ?? "";
  const password = body?.password ?? "";
  if (password && password.length < 8) {
    return NextResponse.json({ error: "Use at least 8 characters for the temporary password." }, { status: 400 });
  }
  const passwordHash = hashPassword(password || randomBytes(24).toString("hex"));
  let error: string | undefined;
  await updateAccounts((accounts) => {
    const result = createApprovedJudge(
      accounts,
      { name: body?.name ?? "", email, passwordHash },
      new Date().toISOString(),
    );
    error = result.error;
    return result.accounts;
  });
  if (error) return NextResponse.json({ error }, { status: 400 });
  return NextResponse.json({
    ok: true,
    googleOnly: !password,
  });
}
