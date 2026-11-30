import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { importApprovedJudges, passwordAuditChange } from "@/lib/accounts";
import { recordFuelAdminChange } from "@/lib/fuelAdmin/store";
import { parseJudgeSpreadsheet } from "@/lib/judgeImport";
import { hashPassword } from "@/lib/password";
import { openSession, SESSION_COOKIE } from "@/lib/session";
import { updateAccounts } from "@/lib/store";

export const runtime = "nodejs";

async function recordRoster(
  email: string,
  changes: { field: string; label: string; old: string; new: string }[],
) {
  await recordFuelAdminChange(
    {
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: new Date().toISOString(),
      email,
      applicationId: "",
      projectName: "Judge access",
      pipeline: "",
      wrote: false,
      scope: "roster",
      changes,
    },
    null,
  );
}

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
  const prepared = parsed.rows.map((row) => {
    const setPassword = Boolean(row.password);
    return {
      email: row.email,
      name: row.name,
      passwordHash: hashPassword(setPassword ? row.password : randomBytes(32).toString("hex")),
      setPassword,
    };
  });

  let summary = { added: [] as string[], updated: [] as string[], skipped: [] as { email: string; reason: string }[] };
  await updateAccounts((accounts) => {
    const result = importApprovedJudges(accounts, prepared, now);
    summary = { added: result.added, updated: result.updated, skipped: result.skipped };
    return result.accounts;
  });

  const passwordEmails = new Set(
    prepared.filter((row) => row.setPassword).map((row) => row.email.trim().toLowerCase()),
  );
  const rosterChanges = [
    ...summary.added.map((email) => ({ field: "judge", label: "Imported judge", old: "", new: email })),
    ...summary.updated.map((email) => ({
      field: "judge",
      label: "Imported pending upgrade",
      old: "pending",
      new: email,
    })),
    ...[...summary.added, ...summary.updated]
      .filter((email) => passwordEmails.has(email))
      .map((email) => passwordAuditChange("password set", email)),
  ];
  if (rosterChanges.length) {
    try {
      await recordRoster(session.email, rosterChanges);
    } catch {
      return NextResponse.json(
        {
          error: "Judges were imported, but the audit log was not updated.",
          ok: true,
          added: summary.added.length,
          updated: summary.updated.length,
          skipped: summary.skipped.length,
          details: summary,
          parseErrors: parsed.errors,
        },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({
    ok: true,
    added: summary.added.length,
    updated: summary.updated.length,
    skipped: summary.skipped.length,
    details: summary,
    parseErrors: parsed.errors,
  });
}
