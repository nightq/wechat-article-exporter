/**
 * 活跃凭证上报
 * 定期将当前登录的 auth-key 上报到服务器，供定时任务使用
 */

import { useLocalStorage } from '@vueuse/core';
import type { LoginAccount } from '~/types/types';

const REPORT_INTERVAL = 5 * 60 * 1000; // 每 5 分钟上报一次
const REPORT_URL = '/api/auth/report-active';

let reportTimer: ReturnType<typeof setInterval> | null = null;

/**
 * 上报活跃凭证
 */
async function reportActiveAuthKey(): Promise<boolean> {
  const loginAccount = useLocalStorage<LoginAccount>('login', null);
  
  if (!loginAccount.value) {
    console.log('[ActiveAuthReporter] 未登录，跳过上报');
    return false;
  }

  const authKey = loginAccount.value.authKey;
  if (!authKey) {
    console.warn('[ActiveAuthReporter] 登录信息中没有 auth-key');
    return false;
  }

  try {
    const response = await $fetch<{ success: boolean; message: string }>(REPORT_URL, {
      method: 'POST',
      headers: {
        'X-Auth-Key': authKey,
      },
    });

    if (response.success) {
      console.log('[ActiveAuthReporter] 活跃凭证上报成功:', response.message);
      return true;
    } else {
      console.warn('[ActiveAuthReporter] 上报失败:', response.message);
      return false;
    }
  } catch (e: any) {
    console.error('[ActiveAuthReporter] 上报异常:', e);
    return false;
  }
}

/**
 * 启动定期上报
 */
export function startActiveAuthReporting(): void {
  if (reportTimer) {
    console.log('[ActiveAuthReporter] 已经在运行中');
    return;
  }

  console.log('[ActiveAuthReporter] 启动定期上报，间隔:', REPORT_INTERVAL / 1000, '秒');
  
  // 立即上报一次
  reportActiveAuthKey();
  
  // 定期上报
  reportTimer = setInterval(() => {
    reportActiveAuthKey();
  }, REPORT_INTERVAL);
}

/**
 * 停止定期上报
 */
export function stopActiveAuthReporting(): void {
  if (reportTimer) {
    clearInterval(reportTimer);
    reportTimer = null;
    console.log('[ActiveAuthReporter] 已停止');
  }
}

/**
 * 检查是否正在上报
 */
export function isActiveAuthReporting(): boolean {
  return reportTimer !== null;
}

/**
 * 立即上报一次（用于手动触发）
 */
export function reportActiveAuthKeyNow(): Promise<boolean> {
  return reportActiveAuthKey();
}

// 默认导出
export default {
  start: startActiveAuthReporting,
  stop: stopActiveAuthReporting,
  isRunning: isActiveAuthReporting,
  reportNow: reportActiveAuthKeyNow,
};
