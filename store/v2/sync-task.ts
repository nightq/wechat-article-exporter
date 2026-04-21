import type { Dexie } from 'dexie';

// 类型定义
export type SyncTaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface SyncTaskResult {
  title: string;
  status: 'success' | 'failed';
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
}

// 客户端存储 - 使用 localStorage 和 IndexedDB 结合
// 任务数据量小，主要存储在 localStorage，IndexedDB 作为补充

/**
 * 获取任务本地存储键
 */
function getTasksStorageKey() {
  return 'batchSyncTasks';
}

/**
 * 从 localStorage 加载任务
 */
function loadTasksFromStorage(): SyncTask[] {
  try {
    const stored = localStorage.getItem(getTasksStorageKey());
    if (stored) {
      const tasks = JSON.parse(stored);
      if (Array.isArray(tasks)) {
        return tasks as SyncTask[];
      }
    }
  } catch (e) {
    console.error('加载任务失败:', e);
  }
  return [];
}

/**
 * 保存任务到 localStorage
 */
function saveTasksToStorage(tasks: SyncTask[]) {
  try {
    localStorage.setItem(getTasksStorageKey(), JSON.stringify(tasks));
  } catch (e) {
    console.error('保存任务失败:', e);
  }
}

/**
 * 从 IndexedDB 加载任务（仅在浏览器环境）
 */
async function loadTasksFromIndexedDB(): Promise<SyncTask[]> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return [];
  }

  try {
    const { db } = await import('./db');
    const tasks = await db.syncTasks.orderBy('createdAt').reverse().toArray();
    return tasks;
  } catch (e) {
    console.error('从 IndexedDB 加载任务失败:', e);
    return [];
  }
}

/**
 * 保存任务到 IndexedDB（仅在浏览器环境）
 */
async function saveTaskToIndexedDB(task: SyncTask) {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return;
  }

  try {
    const { db } = await import('./db');
    await db.syncTasks.put(task);
  } catch (e) {
    console.error('保存任务到 IndexedDB 失败:', e);
  }
}

/**
 * 创建新任务
 */
export async function createSyncTask(options: {
  total: number;
  autoTrigger?: boolean;
  triggerTime?: string;
}): Promise<SyncTask> {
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

  // 同时保存到 localStorage 和 IndexedDB
  const tasks = loadTasksFromStorage();
  tasks.unshift(task);
  saveTasksToStorage(tasks.slice(0, 100)); // 只保留最近100条
  await saveTaskToIndexedDB(task);

  return task;
}

/**
 * 更新任务状态
 */
export async function updateSyncTask(id: string, updates: Partial<SyncTask>): Promise<void> {
  const tasks = loadTasksFromStorage();
  const index = tasks.findIndex(t => t.id === id);
  if (index !== -1) {
    tasks[index] = { ...tasks[index], ...updates };
    saveTasksToStorage(tasks);
    await saveTaskToIndexedDB(tasks[index]);
  } else {
    // 如果本地没有，尝试从 IndexedDB 加载
    const task = await getSyncTask(id);
    if (task) {
      const updatedTask = { ...task, ...updates };
      await saveTaskToIndexedDB(updatedTask);
    }
  }
}

/**
 * 添加任务日志
 */
export async function addSyncTaskLog(id: string, message: string): Promise<void> {
  const tasks = loadTasksFromStorage();
  const index = tasks.findIndex(t => t.id === id);
  if (index !== -1) {
    const logEntry = `[${new Date().toLocaleTimeString()}] ${message}`;
    tasks[index] = {
      ...tasks[index],
      log: [...(tasks[index].log || []), logEntry],
    };
    saveTasksToStorage(tasks);
    await saveTaskToIndexedDB(tasks[index]);
  }
}

/**
 * 添加任务结果
 */
export async function addSyncTaskResult(
  id: string,
  result: SyncTaskResult,
  progress: number
): Promise<void> {
  const tasks = loadTasksFromStorage();
  const index = tasks.findIndex(t => t.id === id);
  if (index !== -1) {
    const task = tasks[index];
    const newResults = [...task.results, result];
    const synced = result.status === 'success' ? task.synced + 1 : task.synced;
    const failed = result.status === 'failed' ? task.failed + 1 : task.failed;

    tasks[index] = {
      ...task,
      results: newResults,
      synced,
      failed,
      progress,
    };
    saveTasksToStorage(tasks);
    await saveTaskToIndexedDB(tasks[index]);
  }
}

/**
 * 获取任务列表（按创建时间倒序）
 */
export async function getSyncTasks(limit: number = 50): Promise<SyncTask[]> {
  // 优先使用 localStorage，然后补充 IndexedDB 的数据
  const localTasks = loadTasksFromStorage();
  const indexedDBTasks = await loadTasksFromIndexedDB();

  // 合并任务（去重）
  const taskMap = new Map<string, SyncTask>();

  localTasks.forEach(task => taskMap.set(task.id, task));
  indexedDBTasks.forEach(task => {
    if (!taskMap.has(task.id)) {
      taskMap.set(task.id, task);
    }
  });

  const tasks = Array.from(taskMap.values());
  return tasks.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}

/**
 * 获取单个任务
 */
export async function getSyncTask(id: string): Promise<SyncTask | undefined> {
  // 先从 localStorage 查找
  const localTasks = loadTasksFromStorage();
  const localTask = localTasks.find(t => t.id === id);
  if (localTask) return localTask;

  // 再从 IndexedDB 查找
  return loadTasksFromIndexedDB().then(tasks => tasks.find(t => t.id === id));
}

/**
 * 清理旧任务（超过30天）
 */
export async function cleanupOldTasks(): Promise<void> {
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

  let tasks = loadTasksFromStorage();
  const oldCount = tasks.length;
  tasks = tasks.filter(t => t.createdAt > thirtyDaysAgo);

  if (tasks.length < oldCount) {
    saveTasksToStorage(tasks);
  }

  // 清理 IndexedDB 中的旧任务
  const indexedDBTasks = await loadTasksFromIndexedDB();
  const oldIndexedDBTasks = indexedDBTasks.filter(t => t.createdAt < thirtyDaysAgo);

  if (oldIndexedDBTasks.length > 0) {
    try {
      const { db } = await import('./db');
      await db.transaction('rw', 'syncTasks', async () => {
        for (const task of oldIndexedDBTasks) {
          await db.syncTasks.delete(task.id);
        }
      });
    } catch (e) {
      console.error('清理旧任务失败:', e);
    }
  }
}
