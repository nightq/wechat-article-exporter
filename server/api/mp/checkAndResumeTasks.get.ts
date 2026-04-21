/**
 * 检查并恢复异常任务
 * 1. 检测运行中但超时的任务，标记为失败
 * 2. 返回被标记的任务列表
 */

import { checkAndMarkTimeoutTasks, getRunningTasks, type SyncTask } from '~/server/utils/sync-task-kv';
import { logToFile } from '~/server/utils/log-file';

export default defineEventHandler(async (event) => {
  try {
    // 检查并标记超时任务
    const timeoutTasks = await checkAndMarkTimeoutTasks();

    // 获取当前运行中的任务
    const runningTasks = await getRunningTasks();

    // 记录日志
    if (timeoutTasks.length > 0) {
      console.log(`[checkAndResumeTasks] 标记 ${timeoutTasks.length} 个超时任务为失败`);
      for (const task of timeoutTasks) {
        logToFile(`[checkAndResumeTasks] 任务 ${task.id} 超时，已标记为失败`);
      }
    }

    return {
      ret: 0,
      data: {
        timeoutTasks: timeoutTasks.map(t => ({
          id: t.id,
          status: t.status,
          error: t.error,
          progress: t.progress,
        })),
        runningCount: runningTasks.length,
        checkedAt: Date.now(),
      },
    };
  } catch (e: any) {
    console.error('[checkAndResumeTasks] 异常:', e);
    return {
      ret: -1,
      errmsg: e.message || '检查任务失败',
    };
  }
});
