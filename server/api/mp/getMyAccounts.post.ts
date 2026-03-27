/**
 * 获取已添加的公众号列表
 */
import { getAllInfo } from '~/server/kv/info';
import { checkRateLimit, getRateLimitStatus } from '~/server/utils/rate-limiter';

export default defineEventHandler(async (event) => {
  // 限流检查
  const clientIp = getClientIp(event);
  const rateLimitKey = `getMyAccounts:${clientIp}`;

  if (!checkRateLimit(rateLimitKey)) {
    const status = getRateLimitStatus(rateLimitKey);
    setResponseStatus(event, 429);
    return {
      ret: -1,
      errmsg: '请求过于频繁，请稍后再试',
      accounts: [],
      total: 0,
    };
  }

  try {
    const accounts = await getAllInfo();
    return {
      ret: 0,
      accounts,
      total: accounts.length,
    };
  } catch (e: any) {
    console.error('获取公众号列表失败:', e);
    return {
      ret: -1,
      errmsg: e.message || '获取公众号列表失败',
      accounts: [],
      total: 0,
    };
  }
});

/**
 * 获取客户端 IP
 */
function getClientIp(event: H3Event): string {
  // 检查 X-Forwarded-For 头（如果有代理）
  const forwardedFor = getHeader(event, 'x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0].trim();
  }

  // 检查 Cloudflare 的 CF-Connecting-IP
  const cfIp = getHeader(event, 'cf-connecting-ip');
  if (cfIp) {
    return cfIp;
  }

  // 使用连接信息
  if (event.context?.env?.JOIN_IP) {
    return event.context.env.JOIN_IP;
  }

  return 'unknown';
}
