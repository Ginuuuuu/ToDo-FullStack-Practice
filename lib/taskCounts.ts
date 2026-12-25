import { pool } from "@/lib/db";
import { ensureRedisReady, redis } from "@/lib/redis";

export type TaskCounts = {
  total: number;
  todo: number;
  doing: number;
  done: number;
};

export type TaskCountsResult = {
  counts: TaskCounts;
  cache: "HIT" | "MISS";
};

const CACHE_TTL_SECONDS = 60;

export function getTaskCountsCacheKey(tenantId: number): string {
  return `t:${tenantId}:task-counts`;
}

export async function getTaskCounts(tenantId: number): Promise<TaskCountsResult> {
  const key = getTaskCountsCacheKey(tenantId);

  try {
    await ensureRedisReady();
    const cached = await redis.get(key);
    if (cached !== null) {
      console.log(`HIT ${key}`);
      return {
        counts: JSON.parse(cached) as TaskCounts,
        cache: "HIT",
      };
    }
  } catch (err) {
    console.error(
      "Redis cache read failed, falling back to PostgreSQL:",
      err instanceof Error ? err.message : "Unknown error"
    );
  }

  const result = await pool.query<TaskCounts>(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE status = 'todo')::int AS todo,
       COUNT(*) FILTER (WHERE status = 'doing')::int AS doing,
       COUNT(*) FILTER (WHERE status = 'done')::int AS done
     FROM tasks
     WHERE tenant_id = $1`,
    [tenantId]
  );

  const counts = result.rows[0] ?? { total: 0, todo: 0, doing: 0, done: 0 };

  try {
    await ensureRedisReady();
    await redis.set(key, JSON.stringify(counts), "EX", CACHE_TTL_SECONDS);
  } catch (err) {
    console.error(
      "Redis cache write failed:",
      err instanceof Error ? err.message : "Unknown error"
    );
  }

  console.log(`MISS ${key}`);
  return { counts, cache: "MISS" };
}

export async function invalidateTaskCountsCache(
  tenantId: number
): Promise<void> {
  const key = getTaskCountsCacheKey(tenantId);

  try {
    await ensureRedisReady();
    await redis.del(key);
  } catch (err) {
    console.error(
      "Redis cache invalidation failed:",
      err instanceof Error ? err.message : "Unknown error"
    );
  }
}
