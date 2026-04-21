<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';

interface SyncTaskResult {
  title: string;
  status: 'success' | 'failed' | 'already_exists';
  id?: number;
  message: string;
}

interface SyncTask {
  id: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  total: number;
  synced: number;
  failed: number;
  results: SyncTaskResult[];
  log: string[];
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  autoTrigger?: boolean;
  triggerTime?: string;
}

const tasks = ref<SyncTask[]>([]);
const loading = ref(false);
const error = ref('');
const refreshInterval = ref<NodeJS.Timeout | null>(null);
const restartingTaskId = ref<string | null>(null);
const restartError = ref('');

// 获取任务列表
async function fetchTasks() {
  try {
    loading.value = true;
    error.value = '';
    const response = await $fetch<{ ret: number; data: SyncTask[] }>('/api/mp/getBatchSyncTasks?limit=50');
    if (response.ret === 0) {
      tasks.value = response.data || [];
    } else {
      error.value = '获取任务列表失败';
    }
  } catch (e: any) {
    error.value = e.message || '获取任务列表失败';
  } finally {
    loading.value = false;
  }
}

// 格式化时间
function formatTime(timestamp: number): string {
  if (!timestamp) return '-';
  return new Date(timestamp).toLocaleString('zh-CN');
}

// 格式化持续时间
function formatDuration(startedAt?: number, completedAt?: number): string {
  if (!startedAt) return '-';
  const end = completedAt || Date.now();
  const duration = Math.floor((end - startedAt) / 1000);
  if (duration < 60) return `${duration}秒`;
  if (duration < 3600) return `${Math.floor(duration / 60)}分${duration % 60}秒`;
  return `${Math.floor(duration / 3600)}时${Math.floor((duration % 3600) / 60)}分`;
}

// 获取状态样式
function getStatusClass(status: string): string {
  const map: Record<string, string> = {
    pending: 'text-yellow-500',
    running: 'text-blue-500',
    completed: 'text-green-500',
    failed: 'text-red-500',
    cancelled: 'text-gray-500',
  };
  return map[status] || 'text-gray-500';
}

// 获取状态文本
function getStatusText(status: string): string {
  const map: Record<string, string> = {
    pending: '等待中',
    running: '运行中',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消',
  };
  return map[status] || status;
}

// 获取进度条颜色
function getProgressColor(status: string): string {
  const map: Record<string, string> = {
    pending: 'bg-yellow-500',
    running: 'bg-blue-500',
    completed: 'bg-green-500',
    failed: 'bg-red-500',
    cancelled: 'bg-gray-500',
  };
  return map[status] || 'bg-gray-500';
}

// 重启任务
async function restartTask(taskId: string) {
  try {
    restartingTaskId.value = taskId;
    restartError.value = '';

    const response = await $fetch<{ ret: number; taskId: string; message: string }>('/api/mp/restartBatchSync', {
      method: 'POST',
      body: { taskId },
    });

    if (response.ret === 0) {
      // 刷新任务列表
      await fetchTasks();
      // 跳转到新任务详情
      await navigateTo(`/dashboard/tasks/${response.taskId}`);
    } else {
      restartError.value = response.errmsg || '重启失败';
    }
  } catch (e: any) {
    restartError.value = e.message || '重启失败';
  } finally {
    restartingTaskId.value = null;
  }
}

onMounted(() => {
  fetchTasks();
  // 每 10 秒自动刷新
  refreshInterval.value = setInterval(fetchTasks, 10000);
});

onUnmounted(() => {
  if (refreshInterval.value) {
    clearInterval(refreshInterval.value);
  }
});
</script>

<template>
  <div class="h-full overflow-y-auto p-6">
    <div class="flex items-center justify-between mb-6">
      <h1 class="text-2xl font-bold">批量同步任务</h1>
      <UButton
        icon="i-lucide:refresh-cw"
        :loading="loading"
        @click="fetchTasks"
      >
        刷新
      </UButton>
    </div>

    <!-- 错误提示 -->
    <UAlert
      v-if="error"
      color="red"
      variant="soft"
      class="mb-4"
    >
      {{ error }}
    </UAlert>

    <!-- 重启错误提示 -->
    <UAlert
      v-if="restartError"
      color="red"
      variant="soft"
      class="mb-4"
    >
      {{ restartError }}
    </UAlert>

    <!-- 任务列表 -->
    <div class="space-y-4 pb-6">
      <div
        v-for="task in tasks"
        :key="task.id"
        class="border rounded-lg p-4 hover:shadow-md transition-shadow"
      >
        <div class="flex items-center justify-between mb-3">
          <div class="flex items-center gap-3">
            <span class="text-sm text-gray-500">{{ task.id }}</span>
            <UBadge
              :color="task.status === 'completed' ? 'green' : task.status === 'running' ? 'blue' : task.status === 'failed' ? 'red' : 'gray'"
              variant="soft"
            >
              {{ getStatusText(task.status) }}
            </UBadge>
            <span v-if="task.autoTrigger" class="text-xs text-blue-500">
              自动触发 {{ task.triggerTime }}
            </span>
          </div>
          <div class="flex items-center gap-2">
            <UButton
              v-if="task.status === 'failed' || task.status === 'completed'"
              size="xs"
              color="orange"
              variant="soft"
              icon="i-lucide:rotate-ccw"
              :loading="restartingTaskId === task.id"
              @click="restartTask(task.id)"
            >
              重启
            </UButton>
            <NuxtLink
              :to="`/dashboard/tasks/${task.id}`"
              class="text-blue-500 hover:text-blue-600 text-sm"
            >
              查看详情 →
            </NuxtLink>
          </div>
        </div>

        <!-- 进度条 -->
        <div class="mb-3">
          <div class="flex justify-between text-sm mb-1">
            <span>进度: {{ task.progress }}%</span>
            <span>{{ task.synced }} / {{ task.total }} 个公众号</span>
          </div>
          <div class="w-full bg-gray-200 rounded-full h-2">
            <div
              class="h-2 rounded-full transition-all duration-300"
              :class="getProgressColor(task.status)"
              :style="{ width: `${task.progress}%` }"
            />
          </div>
        </div>

        <!-- 统计信息 -->
        <div class="flex items-center gap-6 text-sm text-gray-600">
          <span>成功: <span class="text-green-600 font-medium">{{ task.synced }}</span></span>
          <span>失败: <span class="text-red-600 font-medium">{{ task.failed }}</span></span>
          <span>创建时间: {{ formatTime(task.createdAt) }}</span>
          <span v-if="task.startedAt">开始时间: {{ formatTime(task.startedAt) }}</span>
          <span v-if="task.completedAt">完成时间: {{ formatTime(task.completedAt) }}</span>
          <span v-if="task.startedAt">耗时: {{ formatDuration(task.startedAt, task.completedAt) }}</span>
        </div>
      </div>

      <!-- 空状态 -->
      <div v-if="tasks.length === 0 && !loading" class="text-center py-12 text-gray-500">
        <UIcon name="i-lucide:inbox" class="size-12 mx-auto mb-4 opacity-50" />
        <p>暂无任务记录</p>
      </div>

      <!-- 加载中 -->
      <div v-if="loading && tasks.length === 0" class="text-center py-12">
        <ULoadingIcon class="size-8 mx-auto mb-4" />
        <p class="text-gray-500">加载中...</p>
      </div>
    </div>
  </div>
</template>
