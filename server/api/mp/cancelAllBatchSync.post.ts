/**
 * 批量取消所有等待中或运行中的同步任务
 *
 * POST /api/mp/cancelAllBatchSync
 *
 * Response:
 * {
 *   ret: 0,
 *   cancelledCount: 3,
 *   message: '已取消 3 个任务'
 * }
 */

import { getSyncTasks, cancelSyncTask } from '~/server/utils/sync-task-kv';

export default defineEventHandler(async (event) => {
  try {
    // 获取所有任务
    const tasks = await getSyncTasks(100);

    // 筛选出等待中或运行中的任务
    const pendingTasks = tasks.filter(
      task => task.status === 'pending' || task.status === 'running'
    );

    // 取消所有符合条件的任务
    let cancelledCount = 0;
    for (const task of pendingTasks) {
      const success = await cancelSyncTask(task.id);
      if (success) {
        cancelledCount++;
      }
    }

    return {
      ret: 0,
      cancelledCount,
      message: `已取消 ${cancelledCount} 个任务`,
    };
  } catch (e: any) {
    console.error('[cancelAllBatchSync] 批量取消任务出错:', e);
    return {
      ret: -1,
      errmsg: e.message || '批量取消任务失败',
    };
  }
});
