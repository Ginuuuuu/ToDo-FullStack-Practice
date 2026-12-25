import { Worker } from "bullmq";
import type { Job } from "bullmq";
import { Pool } from "pg";

type ReportJobData = {
  reportId: number;
  tenantId: number;
};

type ReportStatus = "queued" | "running" | "done" | "failed";

const QUEUE_NAME = "reports";
const REPORT_DELAY_MS = 3000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

async function updateReportStatus(
  reportId: number,
  tenantId: number,
  status: ReportStatus
): Promise<void> {
  await pool.query(
    `UPDATE reports
     SET status = $1, updated_at = now()
     WHERE id = $2 AND tenant_id = $3`,
    [status, reportId, tenantId]
  );
}

async function processReportJob(job: Job<ReportJobData>): Promise<void> {
  const { reportId, tenantId } = job.data;

  if (!Number.isInteger(reportId) || !Number.isInteger(tenantId)) {
    throw new Error("Invalid report job identifiers");
  }

  const existing = await pool.query<{ status: ReportStatus }>(
    `SELECT status FROM reports WHERE id = $1 AND tenant_id = $2`,
    [reportId, tenantId]
  );

  if (existing.rowCount === 0) {
    throw new Error(`Report ${reportId} not found for tenant ${tenantId}`);
  }

  if (existing.rows[0].status === "done") {
    return;
  }

  await updateReportStatus(reportId, tenantId, "running");

  await new Promise((resolve) => setTimeout(resolve, REPORT_DELAY_MS));

  await updateReportStatus(reportId, tenantId, "done");
}

const worker = new Worker<ReportJobData>(QUEUE_NAME, processReportJob, {
  connection: {
    url: redisUrl,
    maxRetriesPerRequest: null,
  },
});

worker.on("ready", () => {
  console.log("Report worker is listening on queue:", QUEUE_NAME);
});

worker.on("completed", (job) => {
  console.log(
    `Report job ${job.id} completed (reportId=${job.data.reportId}, tenantId=${job.data.tenantId})`
  );
});

worker.on("failed", async (job, err) => {
  if (!job) {
    console.error("Report job failed:", err.message);
    return;
  }

  const maxAttempts = job.opts.attempts ?? 1;
  console.error(
    `Report job ${job.id} failed (attempt ${job.attemptsMade}/${maxAttempts}): ${err.message}`
  );

  if (job.attemptsMade >= maxAttempts) {
    try {
      await updateReportStatus(job.data.reportId, job.data.tenantId, "failed");
    } catch (dbErr) {
      console.error(
        "Failed to mark report as failed:",
        dbErr instanceof Error ? dbErr.message : "Unknown error"
      );
    }
  }
});

worker.on("error", (err) => {
  console.error("Report worker error:", err.message);
});

async function shutdown() {
  await worker.close();
  await pool.end();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
