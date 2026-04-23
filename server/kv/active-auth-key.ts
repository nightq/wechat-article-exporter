/**
 * 活跃 AuthKey 管理
 * 用于定时任务获取当前有效的登录凭证
 * 
 * 原理：
 * 1. 前端页面打开时，定期将 auth-key 上报到服务器
 * 2. 服务器缓存这个 auth-key（带过期时间，如 10 分钟）
 * 3. 定时任务从缓存中获取 auth-key 使用
 * 4. 如果前端页面关闭，缓存过期后定时任务会提示需要打开页面
 */

import type { CookieEntity } from '~/server/utils/CookieStore';

export interface ActiveAuthKey {
  authKey: string;
  token: string;
  cookies: CookieEntity[];
  lastActive: number; // 最后活跃时间戳
  nickname?: string;  // 登录用户昵称
}

const ACTIVE_AUTH_KEY_PREFIX = 'active_auth_key';
const DEFAULT_EXPIRY_SECONDS = 600; // 10 分钟过期

/**
 * 设置活跃的 auth-key（由前端定期上报）
 * @param authKey 登录凭证 key
 * @param data 完整的 cookie 数据
 * @param expirySeconds 过期时间（秒）
 */
export async function setActiveAuthKey(
  authKey: string,
  data: { token: string; cookies: CookieEntity[]; nickname?: string },
  expirySeconds: number = DEFAULT_EXPIRY_SECONDS
): Promise<boolean> {
  const kv = useStorage('kv');
  try {
    const activeKey: ActiveAuthKey = {
      authKey,
      token: data.token,
      cookies: data.cookies,
      lastActive: Date.now(),
      nickname: data.nickname,
    };
    
    await kv.set(ACTIVE_AUTH_KEY_PREFIX, activeKey, {
      expirationTtl: expirySeconds,
    });
    
    console.log(`[ActiveAuthKey] 设置活跃 auth-key: ${authKey.substring(0, 8)}..., 过期时间: ${expirySeconds}秒`);
    return true;
  } catch (err) {
    console.error('[ActiveAuthKey] 设置失败:', err);
    return false;
  }
}

/**
 * 获取当前活跃的 auth-key（由定时任务调用）
 * @returns ActiveAuthKey | null
 */
export async function getActiveAuthKey(): Promise<ActiveAuthKey | null> {
  const kv = useStorage('kv');
  try {
    const data = await kv.get<ActiveAuthKey>(ACTIVE_AUTH_KEY_PREFIX);
    if (!data) {
      console.log('[ActiveAuthKey] 没有活跃的 auth-key');
      return null;
    }
    
    console.log(`[ActiveAuthKey] 获取活跃 auth-key: ${data.authKey.substring(0, 8)}..., 最后活跃: ${new Date(data.lastActive).toLocaleString()}`);
    return data;
  } catch (err) {
    console.error('[ActiveAuthKey] 获取失败:', err);
    return null;
  }
}

/**
 * 刷新活跃时间（延长过期时间）
 * @param authKey 登录凭证 key
 */
export async function refreshActiveAuthKey(authKey: string): Promise<boolean> {
  const kv = useStorage('kv');
  try {
    const existing = await kv.get<ActiveAuthKey>(ACTIVE_AUTH_KEY_PREFIX);
    if (!existing || existing.authKey !== authKey) {
      return false;
    }
    
    // 更新最后活跃时间并延长过期时间
    existing.lastActive = Date.now();
    await kv.set(ACTIVE_AUTH_KEY_PREFIX, existing, {
      expirationTtl: DEFAULT_EXPIRY_SECONDS,
    });
    
    return true;
  } catch (err) {
    console.error('[ActiveAuthKey] 刷新失败:', err);
    return false;
  }
}

/**
 * 清除活跃的 auth-key（登出时调用）
 */
export async function clearActiveAuthKey(): Promise<boolean> {
  const kv = useStorage('kv');
  try {
    await kv.remove(ACTIVE_AUTH_KEY_PREFIX);
    console.log('[ActiveAuthKey] 已清除活跃 auth-key');
    return true;
  } catch (err) {
    console.error('[ActiveAuthKey] 清除失败:', err);
    return false;
  }
}

/**
 * 检查是否有活跃的 auth-key
 */
export async function hasActiveAuthKey(): Promise<boolean> {
  const data = await getActiveAuthKey();
  return data !== null;
}
