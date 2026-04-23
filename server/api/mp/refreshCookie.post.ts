/**
 * 刷新 Cookie 存储
 * 前端定时调用，将浏览器中的有效 cookie 同步到服务器 KV 存储
 *
 * 请求头：
 * - X-Auth-Key: 可选，指定要刷新的 authKey
 *
 * 请求体：
 * - cookies: cookie 字符串数组（从浏览器 document.cookie 获取）
 * - token: 微信 token（从页面 URL 或 cookie 中获取）
 */

import { cookieStore } from '~/server/utils/CookieStore';
import { logToFile } from '~/server/utils/log-file';

interface RefreshCookieBody {
  cookies: string[];  // set-cookie 格式的字符串数组
  token: string;      // 微信 token
  authKey?: string;   // 可选，指定 authKey
}

export default defineEventHandler(async (event) => {
  console.log('========== [refreshCookie] 请求开始 ==========');
  logToFile('[refreshCookie] 收到刷新 cookie 请求');

  try {
    const body = await readBody<RefreshCookieBody>(event);

    if (!body || !body.token || !body.cookies || body.cookies.length === 0) {
      console.warn('[refreshCookie] 请求参数无效');
      logToFile('[refreshCookie] 请求参数无效');
      setResponseStatus(event, 400);
      return {
        ret: -1,
        errmsg: '请求参数无效，需要提供 token 和 cookies',
      };
    }

    const { token, cookies, authKey: providedAuthKey } = body;

    console.log('[refreshCookie] token:', token.substring(0, 10) + '...');
    console.log('[refreshCookie] cookies count:', cookies.length);
    logToFile(`[refreshCookie] token: ${token.substring(0, 10)}..., cookies count: ${cookies.length}`);

    // 生成或使用提供的 authKey
    const authKey = providedAuthKey || crypto.randomUUID().replace(/-/g, '');

    // 存储到 KV
    const success = await cookieStore.setCookie(authKey, token, cookies);

    if (!success) {
      console.error('[refreshCookie] cookie 存储失败');
      logToFile('[refreshCookie] cookie 存储失败');
      setResponseStatus(event, 500);
      return {
        ret: -1,
        errmsg: 'cookie 存储失败',
      };
    }

    console.log('[refreshCookie] cookie 刷新成功, authKey:', authKey.substring(0, 10) + '...');
    logToFile(`[refreshCookie] cookie 刷新成功, authKey: ${authKey.substring(0, 10)}...`);

    // 返回新的 authKey（如果是新生成的）
    return {
      ret: 0,
      errmsg: 'ok',
      authKey,
      refreshedAt: new Date().toISOString(),
    };

  } catch (e: any) {
    console.error('[refreshCookie] 处理异常:', e);
    logToFile(`[refreshCookie] 处理异常: ${String(e)}`);
    setResponseStatus(event, 500);
    return {
      ret: -1,
      errmsg: e.message || '刷新 cookie 失败',
    };
  }
});
