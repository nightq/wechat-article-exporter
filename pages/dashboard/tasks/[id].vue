<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';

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

const route = useRoute();
const taskId = route.params.id as string;

const task = ref<SyncTask | null>(null);
const loading = ref(false);
const error = ref('');
const refreshInterval = ref<NodeJS.Timeout | null>(null);
const restarting = ref(false);
const cancelling = ref(false);
const restartError = ref('');
const cancelError = ref('');

// 获取任务详情
async function fetchTask() {
  try {
    loading.value = true;
    error.value = '';
    const response = await $fetch<{ ret: number; data: SyncTask }>(`/api/mp/getBatchSyncTasks?taskId=${taskId}`);
    if (response.ret === 0) {
      task.value = response.data;
    } else {
      error.value = '获取任务详情失败';
    }
  } catch (e: any) {
    error.value = e.message || '获取任务详情失败';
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

// 获取结果状态样式
function getResultStatusClass(status: string): string {
  const map: Record<string, string> = {
    success: 'text-green-600 bg-green-50',
    failed: 'text-red-600 bg-red-50',
    already_exists: 'text-blue-600 bg-blue-50',
  };
  return map[status] || 'text-gray-600 bg-gray-50';
}

// 获取结果状态文本
function getResultStatusText(status: string): string {
  const map: Record<string, string> = {
    success: '成功',
    failed: '失败',
    already_exists: '已存在',
  };
  return map[status] || status;
}

// 成功的结果
const successResults = computed(() => {
  if (!task.value) return [];
  return task.value.results.filter(r => r.status === 'success' || r.status === 'already_exists');
});

// 失败的结果
const failedResults = computed(() => {
  if (!task.value) return [];
  return task.value.results.filter(r => r.status === 'failed');
});

// 是否正在运行
const isRunning = computed(() => {
  return task.value?.status === 'running' || task.value?.status === 'pending';
});

// 是否可以重启
const canRestart = computed(() => {
  return task.value?.status === 'failed' || task.value?.status === 'completed';
});

// 是否可以取消
const canCancel = computed(() => {
  return task.value?.status === 'pending' || task.value?.status === 'running';
});

// 重启任务
async function restartTask() {
  if (!task.value) return;

  try {
    restarting.value = true;
    restartError.value = '';

    const response = await $fetch<{ ret: number; taskId: string; message: string }>('/api/mp/restartBatchSync', {
      method: 'POST',
      body: { taskId: task.value.id },
    });

    if (response.ret === 0) {
      // 跳转到新任务详情
      await navigateTo(`/dashboard/tasks/${response.taskId}`);
    } else {
      restartError.value = response.errmsg || '重启失败';
    }
  } catch (e: any) {
    restartError.value = e.message || '重启失败';
  } finally {
    restarting.value = false;
  }
}

// 取消任务
async function cancelTask() {
  if (!task.value) return;

  try {
    cancelling.value = true;
    cancelError.value = '';

    const response = await $fetch<{ ret: number; message?: string; errmsg?: string }>('/api/mp/cancelBatchSync', {
      method: 'POST',
      body: { taskId: task.value.id },
    });

    if (response.ret === 0) {
      // 刷新任务详情
      await fetchTask();
    } else {
      cancelError.value = response.errmsg || '取消失败';
    }
  } catch (e: any) {
    cancelError.value = e.message || '取消失败';
  } finally {
    cancelling.value = false;
  }
}

onMounted(() => {
  fetchTask();
  // 如果任务正在运行，每 5 秒自动刷新
  refreshInterval.value = setInterval(() => {
    if (isRunning.value) {
      fetchTask();
    }
  }, 5000);
});

onUnmounted(() => {
  if (refreshInterval.value) {
    clearInterval(refreshInterval.value);
  }
});
</script>

<template>
  <div class="h-full overflow-y-auto p-6">
    <!-- 返回按钮 -->
    <div class="mb-4">
      <NuxtLink
        to="/dashboard/tasks"
        class="inline-flex items-center gap-2 text-gray-600 hover:text-gray-900"
      >
        <UIcon name="i-lucide:arrow-left" class="size-4" />
        返回任务列表
      </NuxtLink>
    </div>

    <div v-if="loading && !task" class="text-center py-12">
      <ULoadingIcon class="size-8 mx-auto mb-4" />
      <p class="text-gray-500">加载中...</p>
    </div>

    <div v-else-if="error" class="text-center py-12">
      <UIcon name="i-lucide:alert-circle" class="size-12 mx-auto mb-4 text-red-500" />
      <p class="text-red-500">{{ error }}</p>
      <UButton class="mt-4" @click="fetchTask">重试</UButton>
    </div>

    <div v-else-if="restartError" class="mb-4">
      <UAlert color="red" variant="soft">
        {{ restartError }}
      </UAlert>
    </div>

    <div v-else-if="cancelError" class="mb-4">
      <UAlert color="red" variant="soft">
        {{ cancelError }}
      </UAlert>
    </div>

    <div v-else-if="task" class="space-y-6 pb-6">
      <!-- 任务标题 -->
      <div class="flex items-center justify-between">
        <div>
          <h1 class="text-2xl font-bold mb-2">任务详情</h1>
          <p class="text-sm text-gray-500">{{ task.id }}</p>
        </div>
        <div class="flex items-center gap-3">
          <UButton
            v-if="canCancel"
            color="red"
            variant="soft"
            icon="i-lucide:x"
            :loading="cancelling"
            @click="cancelTask"
          >
            取消任务
          </UButton>
          <UButton
            v-if="canRestart"
            color="orange"
            variant="soft"
            icon="i-lucide:rotate-ccw"
            :loading="restarting"
            @click="restartTask"
          >
            重启任务
          </UButton>
          <UBadge
            :color="task.status === 'completed' ? 'green' : task.status === 'running' ? 'blue' : task.status === 'failed' ? 'red' : 'gray'"
            size="lg"
          >
            {{ getStatusText(task.status) }}
          </UBadge>
        </div>
      </div>

      <!-- 进度概览 -->
      <div class="border rounded-lg p-6">
        <div class="flex justify-between items-center mb-4">
          <h2 class="text-lg font-semibold">同步进度</h2>
          <span v-if="task.autoTrigger" class="text-sm text-blue-500">
            自动触发时间: {{ task.triggerTime }}
          </span>
        </div>

        <div class="mb-4">
          <div class="flex justify-between text-sm mb-2">
            <span class="text-gray-600">进度: <span class="font-medium">{{ task.progress }}%</span></span>
            <span class="text-gray-600">{{ task.synced }} / {{ task.total }} 个公众号</span>
          </div>
          <div class="w-full bg-gray-200 rounded-full h-3">
            <div
              class="h-3 rounded-full transition-all duration-300"
              :class="getProgressColor(task.status)"
              :style="{ width: `${task.progress}%` }"
            />
          </div>
        </div>

        <div class="grid grid-cols-4 gap-4 text-center">
          <div class="p-4 bg-gray-50 rounded-lg">
            <div class="text-2xl font-bold text-gray-900">{{ task.total }}</div>
            <div class="text-sm text-gray-500">总公众号数</div>
          </div>
          <div class="p-4 bg-green-50 rounded-lg">
            <div class="text-2xl font-bold text-green-600">{{ task.synced }}</div>
            <div class="text-sm text-gray-500">成功同步</div>
          </div>
          <div class="p-4 bg-red-50 rounded-lg">
            <div class="text-2xl font-bold text-red-600">{{ task.failed }}</div>
            <div class="text-sm text-gray-500">失败</div>
          </div>
          <div class="p-4 bg-blue-50 rounded-lg">
            <div class="text-2xl font-bold text-blue-600">
              {{ task.startedAt ? formatDuration(task.startedAt, task.completedAt) : '-' }}
            </div>
            <div class="text-sm text-gray-500">耗时</div>
          </div>
        </div>
      </div>

      <!-- 时间信息 -->
      <div class="border rounded-lg p-6">
        <h2 class="text-lg font-semibold mb-4">时间信息</h2>
        <div class="grid grid-cols-3 gap-4">
          <div>
            <div class="text-sm text-gray-500 mb-1">创建时间</div>
            <div class="font-medium">{{ formatTime(task.createdAt) }}</div>
          </div>
          <div>
            <div class="text-sm text-gray-500 mb-1">开始时间</div>
            <div class="font-medium">{{ task.startedAt ? formatTime(task.startedAt) : '-' }}</div>
          </div>
          <div>
            <div class="text-sm text-gray-500 mb-1">完成时间</div>
            <div class="font-medium">{{ task.completedAt ? formatTime(task.completedAt) : '-' }}</div>
          </div>
        </div>
      </div>

      <!-- 执行日志 -->
      <div class="border rounded-lg p-6">
        <h2 class="text-lg font-semibold mb-4">执行日志</h2>
        <div class="bg-gray-900 text-gray-100 rounded-lg p-4 font-mono text-sm max-h-96 overflow-y-auto">
          <div v-for="(log, index) in task.log" :key="index" class="py-1">
            {{ log }}
          </div>
          <div v-if="task.log.length === 0" class="text-gray-500">
            暂无日志
          </div>
        </div>
      </div>

      <!-- 同步结果 -->
      <div v-if="task.results.length > 0" class="border rounded-lg p-6">
        <h2 class="text-lg font-semibold mb-4">
          同步结果
          <span class="text-sm text-gray-500 ml-2">({{ task.results.length }} 篇文章)</span>
        </h2>

        <!-- 成功结果 -->
        <div v-if="successResults.length > 0" class="mb-6">
          <h3 class="text-sm font-medium text-green-700 mb-2 flex items-center gap-2">
            <UIcon name="i-lucide:check-circle" class="size-4" />
            成功 ({{ successResults.length }})
          </h3>
          <div class="space-y-2">
            <div
              v-for="(result, index) in successResults.slice(0, 10)"
              :key="index"
              class="flex items-center gap-3 p-3 bg-green-50 rounded-lg"
            >
              <UBadge color="green" variant="soft" size="xs">
                {{ getResultStatusText(result.status) }}
              </UBadge>
              <span class="flex-1 truncate">{{ result.title }}</span>
              <span v-if="result.id" class="text-xs text-gray-500">ID: {{ result.id }}</span>
            </div>
            <div v-if="successResults.length > 10" class="text-center text-sm text-gray-500 py-2">
              还有 {{ successResults.length - 10 }} 条成功记录...
            </div>
          </div>
        </div>

        <!-- 失败结果 -->
        <div v-if="failedResults.length > 0">
          <h3 class="text-sm font-medium text-red-700 mb-2 flex items-center gap-2">
            <UIcon name="i-lucide:x-circle" class="size-4" />
            失败 ({{ failedResults.length }})
          </h3>
          <div class="space-y-2">
            <div
              v-for="(result, index) in failedResults"
              :key="index"
              class="flex items-center gap-3 p-3 bg-red-50 rounded-lg"
            >
              <UBadge color="red" variant="soft" size="xs">失败</UBadge>
              <span class="flex-1 truncate">{{ result.title }}</span>
              <span class="text-xs text-red-600">{{ result.message }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
