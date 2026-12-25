import { NextResponse, connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { pool } from "@/lib/db";

const MAX_PG_INT4 = 2147483647;

type ReportRow = {
  id: number;
  tenant_id: number;
  status: "queued" | "running" | "done" | "failed";
  created_at: string;
  updated_at: string;
};

function parseReportId(rawId: string): number | null {
  if (!/^\d+$/.test(rawId)) {
    return null;
  }

  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0 || id > MAX_PG_INT4) {
    return null;
  }

  return id;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id: rawId } = await context.params;
  const reportId = parseReportId(rawId);

  if (reportId === null) {
    return NextResponse.json({ error: "Invalid report ID" }, { status: 400 });
  }

  try {
    const user = await getCurrentUser();
    const result = await pool.query<ReportRow>(
      `SELECT id, tenant_id, status, created_at, updated_at
       FROM reports
       WHERE id = $1 AND tenant_id = $2`,
      [reportId, user.tenantId]
    );

    if (result.rowCount === 0) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }

    return NextResponse.json(result.rows[0], { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch report status" },
      { status: 500 }
    );
  }
}
