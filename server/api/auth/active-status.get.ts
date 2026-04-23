/**
 * 获取活跃凭证状态
 * 用于调试，查看当前服务器端缓存的活跃凭证
 * 
 * GET /api/auth/active-status
 * Headers: X-Auth-Key: xxx (可选，用于验证)
 * 
 * 响应: { hasActiveAuth: boolean, expiresAt?: string, authKey?: string }
 */

import { getActiveAuthKey } from '~/server/kv/active-auth-key';

export default defineEventHandler(async (event) => {
  try {
    const activeAuth = await getActiveAuthKey();

    if (!activeAuth) {
      return {
        hasActiveAuth: false,
        message: '没有可用的活跃凭证',
        hint: '请确保前端页面已登录并保持打开，凭证每 10 分钟过期',
      };
    }

    return {
      hasActiveAuth: true,
      authKey: activeAuth.authKey.substring(0, 8) + '...',
      lastActive: new Date(activeAuth.lastActive).toISOString(),
    };
  } catch (e: any) {
    console.error('[active-status] 异常:', e);
    return {
      hasActiveAuth: false,
      error: e.message,
    };
  }
});
