/**
 * 获取批量同步任务列表
 */

import { getSyncTasks, getSyncTask } from '~/server/utils/sync-task-kv';

export default defineEventHandler(async (event) => {
  // 防止代理服务器缓存
  setHeader(event, 'Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  setHeader(event, 'Pragma', 'no-cache');
  setHeader(event, 'Expires', '0');

  // 获取查询参数
  const query = getQuery(event);
  const taskId = query.taskId as string;
  const limit = parseInt(query.limit as string) || 50;

  try {
    if (taskId) {
      // 获取单个任务
      const task = await getSyncTask(taskId);
      if (!task) {
        setResponseStatus(event, 404);
        return {
          ret: -1,
          errmsg: '任务不存在',
        };
      }
      return {
        ret: 0,
        data: task,
      };
    } else {
      // 获取任务列表
      const tasks = await getSyncTasks(limit);
      return {
        ret: 0,
        data: tasks,
      };
    }
  } catch (e: any) {
    console.error('[getBatchSyncTasks] 请求异常:', e);
    setResponseStatus(event, 500);
    return {
      ret: -1,
      errmsg: e.message || '获取任务列表失败',
    };
  }
});
