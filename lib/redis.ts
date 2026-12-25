import Redis from "ioredis";

export function getRedisUrl(): string {
  return process.env.REDIS_URL || "redis://localhost:6379";
}

export function getBullMQConnectionOptions(forWorker = false) {
  return {
    url: getRedisUrl(),
    maxRetriesPerRequest: forWorker ? null : 1,
    enableOfflineQueue: forWorker,
    connectTimeout: 2000,
  };
}

const globalForRedis = globalThis as unknown as {
  redis?: Redis;
};

export const redis =
  globalForRedis.redis ??
  new Redis(getRedisUrl(), {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 1500,
    enableOfflineQueue: false,
    retryStrategy(times) {
      return Math.min(times * 250, 2000);
    },
  });

if (redis.listenerCount("error") === 0) {
  redis.on("error", (err) => {
    console.error("Redis connection error:", err.message);
  });
}

if (process.env.NODE_ENV !== "production") {
  globalForRedis.redis = redis;
}

export async function ensureRedisReady(): Promise<void> {
  if (redis.status === "ready") {
    return;
  }

  if (redis.status === "wait") {
    await redis.connect();
    return;
  }

  if (redis.status === "connecting") {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("Redis connection timed out"));
      }, 1500);

      function cleanup() {
        clearTimeout(timer);
        redis.off("ready", onReady);
        redis.off("error", onError);
      }

      function onReady() {
        cleanup();
        resolve();
      }

      function onError(err: Error) {
        cleanup();
        reject(err);
      }

      redis.once("ready", onReady);
      redis.once("error", onError);
    });
    return;
  }

  throw new Error(`Redis is unavailable (status: ${redis.status})`);
}
