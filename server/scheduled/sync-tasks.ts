/**
 * 定时批量同步任务
 * 在每天指定时间自动触发批量同步所有公众号最新文章到内容库
 *
 * 使用 Nitro 的定时任务功能
 * 文档: https://nitro.unjs.io/config#schedule
 */

import { callFunctionRT } from '#nitro';

/**
 * 定时任务 - 每天自动触发批量同步
 * 在 nuxt.config.ts 中配置 NUXT_BATCH_SYNC_AUTO_TRIGGER_TIME 环境变量来设置时间
 * 格式: "HH:mm" 或 "HH:mm,HH:mm"，例如 "09:00,18:00"
 */
export default defineNitroPlugin(async () => {
  const runtimeConfig = useRuntimeConfig();
  const rawTriggerTime = runtimeConfig.public.batchSyncAutoTriggerTime;

  // 如果没有配置自动触发时间，跳过
  if (!rawTriggerTime) {
    console.log('[Scheduled] 未配置自动触发时间，跳过定时任务');
    return;
  }

  // 解析多个触发时间
  const triggerTimes = rawTriggerTime.split(',').map(t => t.trim());
  const times: { hours: number; minutes: number; label: string }[] = [];

  for (const t of triggerTimes) {
    const [h, m] = t.split(':').map(Number);
    if (!isNaN(h) && !isNaN(m)) {
      times.push({ hours: h, minutes: m, label: t });
    } else {
      console.error('[Scheduled] 配置的自动触发时间格式错误:', t);
    }
  }

  if (times.length === 0) {
    console.error('[Scheduled] 没有有效的自动触发时间');
    return;
  }

  console.log(`[Scheduled] 已配置自动触发时间: ${times.map(t => t.label).join(', ')}`);

  // 找到最近的一个触发时间
  function getNextTriggerTime(): { date: Date; label: string } {
    const now = new Date();
    let closest: { date: Date; label: string } | null = null;

    for (const t of times) {
      const next = new Date();
      next.setHours(t.hours, t.minutes, 0, 0);

      // 如果今天的时间已过，推到明天
      if (next.getTime() <= now.getTime()) {
        next.setDate(next.getDate() + 1);
      }

      if (!closest || next.getTime() < closest.date.getTime()) {
        closest = { date: next, label: t.label };
      }
    }

    return closest!;
  }

  // 执行批量同步
  async function executeBatchSync(label: string) {
    console.log(`[Scheduled] 开始执行批量同步任务 (触发时间: ${label})...`);

    // 获取活跃的 auth-key
    const { getActiveAuthKey } = await import('~/server/kv/active-auth-key');
    const activeAuth = await getActiveAuthKey();

    if (!activeAuth) {
      console.error('[Scheduled] 没有可用的登录凭证');
      console.error('[Scheduled] 请确保:');
      console.error('  1. 已扫码登录微信公众号');
      console.error('  2. 前端页面保持打开（或定期刷新）');
      console.error('  3. 前端页面正在定期上报活跃凭证');
      console.error('[Scheduled] 提示: 凭证每 10 分钟过期，需要前端页面保持活跃');
      return;
    }

    const authKey = activeAuth.authKey;
    console.log(`[Scheduled] 使用活跃凭证: ${authKey.substring(0, 8)}...`);

    try {
      const response = await $fetch<any>('/api/mp/batchSync', {
        method: 'POST',
        headers: {
          'X-Auth-Key': authKey,
        },
        body: {
          autoTrigger: true,
          triggerTime: label,
        },
        ignoreResponseError: true,
      });

      if (response.ret === 0) {
        console.log('[Scheduled] 批量同步任务执行成功:', response);
      } else {
        console.error('[Scheduled] 批量同步任务执行失败:', response.errmsg);
        if (response.errmsg?.includes('未登录') || response.errmsg?.includes('登录已过期')) {
          console.error('[Scheduled] 登录凭证已过期，请重新打开前端页面并登录');
        }
      }
    } catch (e: any) {
      console.error('[Scheduled] 批量同步请求失败:', e);
    }
  }

  // 设置定时器
  function scheduleNextRun() {
    const { date, label } = getNextTriggerTime();
    const now = new Date();
    const delay = date.getTime() - now.getTime();

    console.log(`[Scheduled] 下次触发时间: ${date.toLocaleString()} (${label}), 等待 ${Math.floor(delay / 1000)} 秒`);

    setTimeout(() => {
      executeBatchSync(label);
      // 任务完成后，重新计算下一次
      scheduleNextRun();
    }, delay);
  }

  // 启动定时任务
  console.log('[Scheduled] 定时批量同步任务已启动');
  scheduleNextRun();
});
