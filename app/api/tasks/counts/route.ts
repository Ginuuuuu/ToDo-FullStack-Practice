import { NextResponse, connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getTaskCounts } from "@/lib/taskCounts";

export async function GET() {
  await connection();

  try {
    const user = await getCurrentUser();
    const result = await getTaskCounts(user.tenantId);
    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch task counts" },
      { status: 500 }
    );
  }
}
