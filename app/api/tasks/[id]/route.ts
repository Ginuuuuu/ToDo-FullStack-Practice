import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { pool } from "@/lib/db";
import { invalidateTaskCountsCache } from "@/lib/taskCounts";

const VALID_STATUSES = new Set(["todo", "doing", "done"]);
const MAX_PG_INT4 = 2147483647;

type TaskStatus = "todo" | "doing" | "done";

type TaskRow = {
  id: number;
  tenant_id: number;
  title: string;
  status: TaskStatus;
  created_at: string;
};

function parseTaskId(rawId: string): number | null {
  if (!/^\d+$/.test(rawId)) {
    return null;
  }

  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0 || id > MAX_PG_INT4) {
    return null;
  }

  return id;
}

function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && VALID_STATUSES.has(value);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id: rawId } = await context.params;
  const taskId = parseTaskId(rawId);

  if (taskId === null) {
    return NextResponse.json({ error: "Invalid task ID" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const status = (body as { status?: unknown }).status;
  if (!isTaskStatus(status)) {
    return NextResponse.json(
      { error: "Status must be one of: todo, doing, done" },
      { status: 400 }
    );
  }

  try {
    const user = await getCurrentUser();
    const result = await pool.query<TaskRow>(
      `UPDATE tasks
       SET status = $1
       WHERE id = $2 AND tenant_id = $3
       RETURNING id, tenant_id, title, status, created_at`,
      [status, taskId, user.tenantId]
    );

    if (result.rowCount === 0) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    await invalidateTaskCountsCache(user.tenantId);

    return NextResponse.json(result.rows[0], { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to update task" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id: rawId } = await context.params;
  const taskId = parseTaskId(rawId);

  if (taskId === null) {
    return NextResponse.json({ error: "Invalid task ID" }, { status: 400 });
  }

  try {
    const user = await getCurrentUser();
    const result = await pool.query<{ id: number }>(
      `DELETE FROM tasks
       WHERE id = $1 AND tenant_id = $2
       RETURNING id`,
      [taskId, user.tenantId]
    );

    if (result.rowCount === 0) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    return NextResponse.json(
      { deleted: true, id: result.rows[0].id },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to delete task" },
      { status: 500 }
    );
  }
}
