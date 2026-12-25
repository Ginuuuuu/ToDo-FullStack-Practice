import { Queue } from "bullmq";
import { getBullMQConnectionOptions } from "@/lib/redis";

export type ReportJobData = {
  reportId: number;
  tenantId: number;
};

export const REPORTS_QUEUE_NAME = "reports";

const globalForQueue = globalThis as unknown as {
  reportsQueue?: Queue<ReportJobData>;
};

export function getReportsQueue(): Queue<ReportJobData> {
  if (!globalForQueue.reportsQueue) {
    const queue = new Queue<ReportJobData>(REPORTS_QUEUE_NAME, {
      connection: getBullMQConnectionOptions(false),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 2000,
        },
      },
    });

    queue.on("error", (err) => {
      console.error("Reports queue error:", err.message);
    });

    globalForQueue.reportsQueue = queue;
  }

  return globalForQueue.reportsQueue;
}

export async function enqueueReportJob(
  reportId: number,
  tenantId: number
): Promise<void> {
  const queue = getReportsQueue();

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      queue.waitUntilReady(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Redis queue unavailable")),
          2000
        );
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }

  await queue.add(
    "generate-report",
    { reportId, tenantId },
    {
      jobId: `report-${tenantId}-${reportId}`,
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
    }
  );
}
