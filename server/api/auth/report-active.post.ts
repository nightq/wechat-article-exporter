/**
 * 上报活跃 AuthKey
 * 前端页面定期调用此接口，将当前登录的 auth-key 上报到服务器缓存
 * 
 * POST /api/auth/report-active
 * Headers: X-Auth-Key: xxx
 * 
 * 响应: { success: true, message: '已记录' }
 */

import { getCookieFromStore } from '~/server/utils/CookieStore';
import { setActiveAuthKey } from '~/server/kv/active-auth-key';

export default defineEventHandler(async (event) => {
  try {
    // 从请求头获取 auth-key
    const authKey = getRequestHeader(event, 'X-Auth-Key') || getRequestHeader(event, 'x-auth-key');
    
    if (!authKey) {
      return {
        success: false,
        message: '缺少 X-Auth-Key 请求头',
      };
    }

    // 从 CookieStore 获取完整的 cookie 数据
    const cookieData = await getCookieFromStore(event);
    
    if (!cookieData) {
      return {
        success: false,
        message: '无效的 auth-key，请重新登录',
      };
    }

    // 获取 token
    const { cookieStore } = await import('~/server/utils/CookieStore');
    const accountCookie = await cookieStore.getAccountCookie(authKey);
    
    if (!accountCookie) {
      return {
        success: false,
        message: '无法获取登录凭证',
      };
    }

    // 存储到活跃 auth-key 缓存
    const success = await setActiveAuthKey(authKey, {
      token: accountCookie.token,
      cookies: accountCookie.toJSON().cookies,
    });

    if (success) {
      return {
        success: true,
        message: '活跃凭证已记录',
        expiresIn: '10分钟',
      };
    } else {
      return {
        success: false,
        message: '记录失败',
      };
    }
  } catch (e: any) {
    console.error('[report-active] 异常:', e);
    return {
      success: false,
      message: '服务器错误: ' + e.message,
    };
  }
});
