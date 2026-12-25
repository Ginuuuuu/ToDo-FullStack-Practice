import { NextResponse, connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { invalidateTaskCountsCache } from "@/lib/taskCounts";

type TaskRow = {
  id: number;
  tenant_id: number;
  title: string;
  status: "todo" | "doing" | "done";
  created_at: string;
};

export async function GET() {
  await connection();

  try {
    const user = await getCurrentUser();
    const result = await pool.query<TaskRow>(
      `SELECT id, tenant_id, title, status, created_at
       FROM tasks
       WHERE tenant_id = $1
       ORDER BY created_at DESC, id DESC`,
      [user.tenantId]
    );

    return NextResponse.json({ tasks: result.rows }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch tasks" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const rawTitle = (body as { title?: unknown }).title;
  if (typeof rawTitle !== "string") {
    return NextResponse.json(
      { error: "Title must be a string" },
      { status: 400 }
    );
  }

  const title = rawTitle.trim();
  if (title.length < 1 || title.length > 200) {
    return NextResponse.json(
      { error: "Title must be between 1 and 200 characters" },
      { status: 400 }
    );
  }

  try {
    const user = await getCurrentUser();
    const result = await pool.query<TaskRow>(
      `INSERT INTO tasks (tenant_id, title)
       VALUES ($1, $2)
       RETURNING id, tenant_id, title, status, created_at`,
      [user.tenantId, title]
    );

    await invalidateTaskCountsCache(user.tenantId);

    return NextResponse.json(result.rows[0], { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to create task" },
      { status: 500 }
    );
  }
}
