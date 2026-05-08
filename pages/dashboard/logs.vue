<template>
  <div class="h-full flex flex-col">
    <Teleport defer to="#title">
      <h1 class="text-[28px] leading-[34px] text-slate-12 dark:text-slate-50 font-bold">实时日志</h1>
    </Teleport>

    <div class="h-full p-6 flex flex-col">
      <div class="bg-white dark:bg-slate-800 rounded-lg border border-gray-200 dark:border-slate-700 flex-1 flex flex-col overflow-hidden">
        <!-- 工具栏 -->
        <div class="p-4 border-b border-gray-200 dark:border-slate-700 flex items-center gap-3">
          <UButton @click="fetchLogs" :loading="loading" icon="i-lucide:refresh">
            刷新
          </UButton>
          <UButton v-if="hasLogs" @click="clearLogs" color="red" icon="i-lucide:trash-2">
            清空
          </UButton>
          <USwitch v-model="autoRefresh" label="自动刷新" />
          <span class="text-sm text-gray-500 ml-auto">{{ logCount }} 条日志</span>
        </div>

        <!-- 日志区域 -->
        <div class="flex-1 overflow-auto font-mono text-sm p-4 space-y-1 bg-slate-50 dark:bg-slate-900">
          <div v-if="!hasLogs" class="text-center text-gray-400 mt-20">
            暂无日志，调用接口后会自动显示
          </div>
          <div v-for="(log, index) in logs" :key="index" class="whitespace-pre-wrap break-all">
            <span class="text-gray-400 select-none" style="min-width: 60px; display: inline-block;">
              {{ index + 1 }}.
            </span>
            <span :class="logTypeClass(log.type)">
              {{ log.prefix }} {{ log.timestamp }}
            </span>
            <pre class="inline-block mt-1">{{ log.message }}</pre>
          </div>
          <div ref="bottomRef" style="height: 20px;"></div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const logs = ref<Array<{ type: string; prefix: string; timestamp: string; message: string }>>([]);
const loading = ref(false);
const autoRefresh = ref(true);
const bottomRef = ref<HTMLDivElement | null>(null);

const hasLogs = computed(() => logs.value.length > 0);
const logCount = computed(() => logs.value.length);

function logTypeClass(type: string) {
  if (type === '请求') return 'text-blue-600 dark:text-blue-400 font-bold';
  if (type === '响应') return 'text-green-600 dark:text-green-400 font-bold';
  return 'text-gray-600 dark:text-gray-400';
}

async function fetchLogs() {
  loading.value = true;
  try {
    // 不再需要 key 参数
    const response = await useFetch('/api/debug/logs', {
      method: 'GET',
    });
    if (response.data.value && response.data.value.ret === 0) {
      logs.value = response.data.value.logs.map((line: string) => {
        // 解析日志行：[timestamp] [tag] message
        const match = line.match(/^\[([^\]]+)]\s+\[([^\]]+)]\s*(.*)$/);
        if (match) {
          return {
            type: match[2],
            prefix: `[${match[2]}]`,
            timestamp: match[1],
            message: match[3],
          };
        }
        return { type: 'info', prefix: 'INFO', timestamp: '', message: line };
      });
    }
  } catch (e) {
    console.error('获取日志失败:', e);
  } finally {
    loading.value = false;
  }
}

async function clearLogs() {
  try {
    // 不再需要 key 参数
    await $fetch('/api/debug/logs', { method: 'POST' });
    logs.value = [];
  } catch (e) {
    console.error('清空日志失败:', e);
  }
}

// 自动刷新
watch(autoRefresh, val => {
  if (val) {
    fetchLogs();
    setInterval(fetchLogs, 2000);
  }
});

onMounted(() => {
  if (autoRefresh.value) {
    fetchLogs();
    setInterval(fetchLogs, 2000);
  }
});

// 滚动到底部
watch(
  logs,
  () => {
    nextTick(() => {
      bottomRef?.value?.scrollIntoView({ behavior: 'smooth' });
    });
  },
  { deep: true }
);
</script>
