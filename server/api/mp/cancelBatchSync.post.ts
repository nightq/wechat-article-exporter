/**
 * 取消批量同步任务
 * 将未完成的任务标记为已取消
 *
 * POST /api/mp/cancelBatchSync
 * Body: { taskId: string }
 *
 * Response:
 * {
 *   ret: 0,
 *   message: '任务已取消'
 * }
 */

import { cancelSyncTask, getSyncTask } from '~/server/utils/sync-task-kv';

interface RequestBody {
  taskId: string;
}

export default defineEventHandler(async (event) => {
  try {
    const body = await readBody<RequestBody>(event);
    const { taskId } = body;

    if (!taskId) {
      return {
        ret: -1,
        errmsg: '缺少任务ID',
      };
    }

    // 获取任务信息
    const task = await getSyncTask(taskId);
    if (!task) {
      return {
        ret: -1,
        errmsg: '任务不存在',
      };
    }

    // 检查任务状态
    if (task.status !== 'pending' && task.status !== 'running') {
      return {
        ret: -1,
        errmsg: `任务当前状态为 ${task.status}，无法取消`,
      };
    }

    // 取消任务
    const success = await cancelSyncTask(taskId);

    if (success) {
      return {
        ret: 0,
        message: '任务已取消',
      };
    } else {
      return {
        ret: -1,
        errmsg: '取消任务失败',
      };
    }
  } catch (e: any) {
    console.error('[cancelBatchSync] 取消任务出错:', e);
    return {
      ret: -1,
      errmsg: e.message || '取消任务失败',
    };
  }
});
