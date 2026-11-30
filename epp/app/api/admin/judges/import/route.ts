import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { importApprovedJudges } from "@/lib/accounts";
import { parseJudgeSpreadsheet } from "@/lib/judgeImport";
import { hashPassword } from "@/lib/password";
import { openSession, SESSION_COOKIE } from "@/lib/session";
import { updateAccounts } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await openSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session || session.role !== "admin") {
    return NextResponse.json({ error: "Sign in as an admin." }, { status: 401 });
  }

  const contentType = request.headers.get("content-type") || "";
  let spreadsheet = "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    if (typeof form.get("text") === "string" && String(form.get("text")).trim()) {
      spreadsheet = String(form.get("text"));
    } else if (file && typeof file === "object" && "text" in file) {
      const name = "name" in file ? String(file.name || "") : "";
      if (name && !/\.(csv|tsv|txt)$/i.test(name)) {
        return NextResponse.json(
          { error: "Upload a CSV or TSV export from Excel or Google Sheets." },
          { status: 400 },
        );
      }
      spreadsheet = await file.text();
    }
  } else {
    const body = (await request.json().catch(() => null)) as { text?: string } | null;
    spreadsheet = body?.text ?? "";
  }

  if (!spreadsheet.trim()) {
    return NextResponse.json({ error: "Choose a spreadsheet or paste CSV rows." }, { status: 400 });
  }

  const parsed = parseJudgeSpreadsheet(spreadsheet);
  if (!parsed.rows.length) {
    return NextResponse.json(
      {
        error: parsed.errors[0]?.message || "No valid judge rows were found.",
        parseErrors: parsed.errors,
      },
      { status: 400 },
    );
  }

  const now = new Date().toISOString();
  const prepared = parsed.rows.map((row) => ({
    email: row.email,
    name: row.name,
    passwordHash: hashPassword(row.password || randomBytes(24).toString("hex")),
  }));

  let summary = { added: [] as string[], updated: [] as string[], skipped: [] as { email: string; reason: string }[] };
  await updateAccounts((accounts) => {
    const result = importApprovedJudges(accounts, prepared, now);
    summary = { added: result.added, updated: result.updated, skipped: result.skipped };
    return result.accounts;
  });

  return NextResponse.json({
    ok: true,
    added: summary.added.length,
    updated: summary.updated.length,
    skipped: summary.skipped.length,
    details: summary,
    parseErrors: parsed.errors,
  });
}
