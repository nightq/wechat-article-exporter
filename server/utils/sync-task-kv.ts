/**
 * 服务端任务存储 - 使用 KV 存储
 * 替代原来的 localStorage + IndexedDB 方案
 */

import type { H3Event } from 'h3';

// 类型定义
export type SyncTaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface SyncTaskResult {
  title: string;
  status: 'success' | 'failed' | 'already_exists';
  id?: number;
  message: string;
}

export interface SyncTask {
  id: string; // 主键，使用时间戳+随机数
  status: SyncTaskStatus;
  progress: number; // 进度 0-100
  total: number; // 总共需要处理的公众号数量
  synced: number; // 成功同步数量
  failed: number; // 失败数量
  results: SyncTaskResult[]; // 详细结果
  log: string[]; // 日志记录
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  autoTrigger?: boolean; // 是否自动触发
  triggerTime?: string; // 触发时间（HH:mm格式）
  // 断点恢复相关字段
  processedAccounts?: string[]; // 已处理的公众号 fakeid 列表
  currentAccountIndex?: number; // 当前处理到的索引
  error?: string; // 错误信息（失败时）
  lastHeartbeat?: number; // 最后心跳时间
}

// 心跳超时时间（毫秒）- 10分钟无更新则认为任务异常
export const TASK_HEARTBEAT_TIMEOUT = 10 * 60 * 1000;

// KV 存储键前缀
const TASK_KEY_PREFIX = 'sync:task:';
const TASK_INDEX_KEY = 'sync:task:index';

/**
 * 获取任务存储键
 */
function getTaskKey(id: string): string {
  return `${TASK_KEY_PREFIX}${id}`;
}

/**
 * 创建新任务
 */
export async function createSyncTask(options: {
  total: number;
  autoTrigger?: boolean;
  triggerTime?: string;
}): Promise<SyncTask> {
  const kv = useStorage('kv');
  const id = `${Date.now()}-${Math.random().toString(36).substring(2, 10)}`;
  const task: SyncTask = {
    id,
    status: 'pending',
    progress: 0,
    total: options.total,
    synced: 0,
    failed: 0,
    results: [],
    log: [`任务创建时间: ${new Date().toLocaleString()}`],
    createdAt: Date.now(),
    autoTrigger: options.autoTrigger,
    triggerTime: options.triggerTime,
  };

  // 保存任务到 KV
  await kv.set(getTaskKey(id), task, { expirationTtl: 60 * 60 * 24 * 7 }); // 7天过期

  // 更新索引
  const index = (await kv.get<string[]>(TASK_INDEX_KEY)) || [];
  index.unshift(id);
  await kv.set(TASK_INDEX_KEY, index.slice(0, 100), { expirationTtl: 60 * 60 * 24 * 7 });

  return task;
}

/**
 * 更新任务状态
 */
export async function updateSyncTask(id: string, updates: Partial<SyncTask>): Promise<void> {
  const kv = useStorage('kv');
  const key = getTaskKey(id);
  const existing = await kv.get<SyncTask>(key);

  if (existing) {
    const updated = { ...existing, ...updates };
    await kv.set(key, updated, { expirationTtl: 60 * 60 * 24 * 7 });
  }
}

/**
 * 添加任务日志
 */
export async function addSyncTaskLog(id: string, message: string): Promise<void> {
  const kv = useStorage('kv');
  const key = getTaskKey(id);
  const task = await kv.get<SyncTask>(key);

  if (task) {
    const logEntry = `[${new Date().toLocaleTimeString()}] ${message}`;
    task.log = [...(task.log || []), logEntry];
    await kv.set(key, task, { expirationTtl: 60 * 60 * 24 * 7 });
  }
}

/**
 * 添加任务结果
 */
export async function addSyncTaskResult(id: string, result: SyncTaskResult, progress: number): Promise<void> {
  const kv = useStorage('kv');
  const key = getTaskKey(id);
  const task = await kv.get<SyncTask>(key);

  if (task) {
    task.results = [...task.results, result];
    if (result.status === 'success' || result.status === 'already_exists') {
      task.synced = task.synced + 1;
    } else {
      task.failed = task.failed + 1;
    }
    task.progress = progress;
    await kv.set(key, task, { expirationTtl: 60 * 60 * 24 * 7 });
  }
}

/**
 * 获取任务列表（按创建时间倒序）
 */
export async function getSyncTasks(limit: number = 50): Promise<SyncTask[]> {
  const kv = useStorage('kv');
  const index = (await kv.get<string[]>(TASK_INDEX_KEY)) || [];

  const tasks: SyncTask[] = [];
  for (const id of index.slice(0, limit)) {
    const task = await kv.get<SyncTask>(getTaskKey(id));
    if (task) {
      tasks.push(task);
    }
  }

  return tasks.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * 获取单个任务
 */
export async function getSyncTask(id: string): Promise<SyncTask | undefined> {
  const kv = useStorage('kv');
  return await kv.get<SyncTask>(getTaskKey(id));
}

/**
 * 更新任务心跳
 */
export async function updateTaskHeartbeat(id: string): Promise<void> {
  const kv = useStorage('kv');
  const key = getTaskKey(id);
  const existing = await kv.get<SyncTask>(key);

  if (existing && existing.status === 'running') {
    await kv.set(key, { ...existing, lastHeartbeat: Date.now() }, { expirationTtl: 60 * 60 * 24 * 7 });
  }
}

/**
 * 检查并标记超时任务
 * 返回被标记为失败的任务列表
 */
export async function checkAndMarkTimeoutTasks(): Promise<SyncTask[]> {
  const kv = useStorage('kv');
  const index = (await kv.get<string[]>(TASK_INDEX_KEY)) || [];
  const timeoutTasks: SyncTask[] = [];
  const now = Date.now();

  for (const id of index) {
    const task = await kv.get<SyncTask>(getTaskKey(id));
    if (task && task.status === 'running') {
      const lastHeartbeat = task.lastHeartbeat || task.startedAt || task.createdAt;
      if (now - lastHeartbeat > TASK_HEARTBEAT_TIMEOUT) {
        // 标记为失败
        const updatedTask: SyncTask = {
          ...task,
          status: 'failed',
          error: '任务超时：超过10分钟无心跳更新，服务可能已停止',
          completedAt: now,
        };
        await kv.set(getTaskKey(id), updatedTask, { expirationTtl: 60 * 60 * 24 * 7 });
        timeoutTasks.push(updatedTask);
      }
    }
  }

  return timeoutTasks;
}

/**
 * 获取所有运行中的任务
 */
export async function getRunningTasks(): Promise<SyncTask[]> {
  const kv = useStorage('kv');
  const index = (await kv.get<string[]>(TASK_INDEX_KEY)) || [];
  const runningTasks: SyncTask[] = [];

  for (const id of index) {
    const task = await kv.get<SyncTask>(getTaskKey(id));
    if (task && task.status === 'running') {
      runningTasks.push(task);
    }
  }

  return runningTasks;
}

/**
 * 清理旧任务（超过7天）
 */
export async function cleanupOldTasks(): Promise<void> {
  const kv = useStorage('kv');
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

  const index = (await kv.get<string[]>(TASK_INDEX_KEY)) || [];
  const validIds: string[] = [];

  for (const id of index) {
    const task = await kv.get<SyncTask>(getTaskKey(id));
    if (task && task.createdAt > sevenDaysAgo) {
      validIds.push(id);
    } else if (task) {
      // 删除过期任务
      await kv.remove(getTaskKey(id));
    }
  }

  await kv.set(TASK_INDEX_KEY, validIds, { expirationTtl: 60 * 60 * 24 * 7 });
}

/**
 * 取消任务
 * 将任务状态标记为 cancelled
 */
export async function cancelSyncTask(id: string): Promise<boolean> {
  const kv = useStorage('kv');
  const key = getTaskKey(id);
  const task = await kv.get<SyncTask>(key);

  if (!task) {
    return false;
  }

  // 只能取消 pending 或 running 状态的任务
  if (task.status !== 'pending' && task.status !== 'running') {
    return false;
  }

  const updatedTask: SyncTask = {
    ...task,
    status: 'cancelled',
    completedAt: Date.now(),
    error: '任务已取消',
  };

  await kv.set(key, updatedTask, { expirationTtl: 60 * 60 * 24 * 7 });
  return true;
}
