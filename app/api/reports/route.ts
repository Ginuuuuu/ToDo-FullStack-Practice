import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enqueueReportJob } from "@/lib/queue";
import { ensureRedisReady, redis } from "@/lib/redis";

type ReportStatus = "queued" | "running" | "done" | "failed";

type ReportRow = {
  id: number;
  tenant_id: number;
  status: ReportStatus;
  created_at: string;
  updated_at: string;
};

function getIdempotencyRedisKey(tenantId: number, key: string): string {
  return `t:${tenantId}:report-idem:${key}`;
}

async function readIdempotencyKey(request: Request): Promise<string | null> {
  const headerKey = request.headers.get("idempotency-key")?.trim();
  if (headerKey) {
    return headerKey.slice(0, 128);
  }

  const rawText = await request.text();
  if (!rawText.trim()) {
    return null;
  }

  const parsed: unknown = JSON.parse(rawText);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Invalid request body");
  }

  const bodyKey = (parsed as { idempotencyKey?: unknown }).idempotencyKey;
  if (typeof bodyKey === "string" && bodyKey.trim()) {
    return bodyKey.trim().slice(0, 128);
  }

  return null;
}

export async function POST(request: Request) {
  let idempotencyKey: string | null = null;
  try {
    idempotencyKey = await readIdempotencyKey(request);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const user = await getCurrentUser();

  if (idempotencyKey) {
    try {
      await ensureRedisReady();
      const existingId = await redis.get(
        getIdempotencyRedisKey(user.tenantId, idempotencyKey)
      );
      if (existingId) {
        const existingResult = await pool.query<ReportRow>(
          `SELECT id, tenant_id, status, created_at, updated_at
           FROM reports
           WHERE id = $1 AND tenant_id = $2`,
          [Number(existingId), user.tenantId]
        );
        if (existingResult.rows[0]) {
          return NextResponse.json(existingResult.rows[0], { status: 200 });
        }
      }
    } catch {
      // Proceed to PostgreSQL idempotency check if Redis lookup fails.
    }
  }

  try {
    const activeResult = await pool.query<ReportRow>(
      `SELECT id, tenant_id, status, created_at, updated_at
       FROM reports
       WHERE tenant_id = $1 AND status IN ('queued', 'running')
       ORDER BY id DESC
       LIMIT 1`,
      [user.tenantId]
    );

    if (activeResult.rows[0]) {
      return NextResponse.json(activeResult.rows[0], { status: 200 });
    }
  } catch {
    return NextResponse.json(
      { error: "Failed to check existing reports" },
      { status: 500 }
    );
  }

  let createdReport: ReportRow;

  try {
    const insertResult = await pool.query<ReportRow>(
      `INSERT INTO reports (tenant_id, status)
       VALUES ($1, 'queued')
       RETURNING id, tenant_id, status, created_at, updated_at`,
      [user.tenantId]
    );
    createdReport = insertResult.rows[0];
  } catch {
    return NextResponse.json(
      { error: "Failed to create report" },
      { status: 500 }
    );
  }

  try {
    await enqueueReportJob(createdReport.id, user.tenantId);
  } catch {
    await pool
      .query(`DELETE FROM reports WHERE id = $1 AND tenant_id = $2`, [
        createdReport.id,
        user.tenantId,
      ])
      .catch(() => {});

    return NextResponse.json(
      { error: "Failed to queue report generation" },
      { status: 503 }
    );
  }

  if (idempotencyKey) {
    try {
      await ensureRedisReady();
      await redis.set(
        getIdempotencyRedisKey(user.tenantId, idempotencyKey),
        String(createdReport.id),
        "EX",
        3600
      );
    } catch {
      // Non-fatal: report is already persisted and queued.
    }
  }

  return NextResponse.json(createdReport, { status: 201 });
}
