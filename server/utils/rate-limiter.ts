/**
 * 简单的内存限流器
 * 使用滑动窗口算法 tracking 请求次数
 */
interface RateLimitEntry {
  count: number;
  windowStart: number;
}

const rateLimitMap: Map<string, RateLimitEntry> = new Map();

const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 分钟窗口
const RATE_LIMIT_MAX_REQUESTS = 60; // 最多 60 次请求/分钟

/**
 * 检查是否超过限流
 * @param key 限流键（如 IP 或 API명）
 * @returns true 表示允许请求，false 表示被限流
 */
export function checkRateLimit(key: string): boolean {
  const now = Date.now();
  let entry = rateLimitMap.get(key);

  // 如果没有entries或窗口已过期，创建新的窗口
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    entry = {
      count: 1,
      windowStart: now,
    };
    rateLimitMap.set(key, entry);
    return true;
  }

  // 增加计数
  entry.count++;

  // 检查是否超过限制
  if (entry.count > RATE_LIMIT_MAX_REQUESTS) {
    return false;
  }

  rateLimitMap.set(key, entry);
  return true;
}

/**
 * 获取当前限流状态
 * @param key 限流键
 * @returns { allowed: boolean, remaining: number, resetAt: number }
 */
export function getRateLimitStatus(key: string): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const entry = rateLimitMap.get(key);

  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    return {
      allowed: true,
      remaining: RATE_LIMIT_MAX_REQUESTS,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    };
  }

  const remaining = Math.max(0, RATE_LIMIT_MAX_REQUESTS - entry.count);
  return {
    allowed: entry.count <= RATE_LIMIT_MAX_REQUESTS,
    remaining,
    resetAt: entry.windowStart + RATE_LIMIT_WINDOW_MS,
  };
}

/**
 * 清除限流状态（测试用）
 */
export function clearRateLimit(key?: string): void {
  if (key) {
    rateLimitMap.delete(key);
  } else {
    rateLimitMap.clear();
  }
}
