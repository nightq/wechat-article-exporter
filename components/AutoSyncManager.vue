<script setup lang="ts">
/**
 * 定时同步任务管理器
 * 每4小时自动执行批量同步
 */

const SYNC_INTERVAL = 4 * 60 * 60 * 1000; // 4小时
const STORAGE_KEY = 'wechat_auto_sync_enabled';
const LAST_SYNC_KEY = 'wechat_last_auto_sync';

// 状态
const isEnabled = ref(true);
const isSyncing = ref(false);
const lastSyncTime = ref<string>('');
const nextSyncTime = ref<string>('');
const syncCount = ref(0);
const testSyncCountdown = ref(0);
const testSyncTimer = ref<number | null>(null);

// 定时器
let syncTimer: number | null = null;
let countdownTimer: number | null = null;

// 初始化
onMounted(() => {
  // 从 localStorage 读取开关状态
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved !== null) {
    isEnabled.value = saved === 'true';
  }

  // 读取上次同步时间
  const lastSync = localStorage.getItem(LAST_SYNC_KEY);
  if (lastSync) {
    lastSyncTime.value = new Date(parseInt(lastSync)).toLocaleString();
  }

  // 如果开启，启动定时器
  if (isEnabled.value) {
    startAutoSync();
  }

  // 启动倒计时更新
  startCountdown();
});

onUnmounted(() => {
  stopAutoSync();
  stopCountdown();
  stopTestSync();
});

// 切换开关
function toggleAutoSync() {
  isEnabled.value = !isEnabled.value;
  localStorage.setItem(STORAGE_KEY, isEnabled.value.toString());

  if (isEnabled.value) {
    startAutoSync();
    useToast().add({
      title: '自动同步已开启',
      description: '每4小时将自动同步一次文章',
      color: 'green',
    });
  } else {
    stopAutoSync();
    useToast().add({
      title: '自动同步已关闭',
      color: 'gray',
    });
  }
}

// 启动自动同步
function startAutoSync() {
  // 立即检查是否需要同步
  checkAndSync();

  // 设置定时器
  syncTimer = window.setInterval(() => {
    checkAndSync();
  }, SYNC_INTERVAL);

  console.log('[AutoSync] 自动同步已启动，间隔:', SYNC_INTERVAL / 1000 / 60 / 60, '小时');
}

// 停止自动同步
function stopAutoSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  console.log('[AutoSync] 自动同步已停止');
}

// 检查并执行同步
async function checkAndSync() {
  const lastSync = localStorage.getItem(LAST_SYNC_KEY);
  const now = Date.now();

  // 如果从未同步过，或者距离上次同步超过4小时
  if (!lastSync || (now - parseInt(lastSync)) >= SYNC_INTERVAL) {
    await performSync();
  }
}

// 执行同步
async function performSync() {
  if (isSyncing.value) {
    console.log('[AutoSync] 正在同步中，跳过本次');
    return;
  }

  isSyncing.value = true;
  console.log('[AutoSync] 开始自动同步...');

  try {
    // 使用 $fetch，自动携带 cookie（与批量同步保持一致）
    const result = await $fetch<any>('/api/mp/batchSync', {
      method: 'POST',
      body: {
        count: 2,
        autoTrigger: true,
        triggerTime: new Date().toISOString(),
      },
      ignoreResponseError: true,
    });

    if (result.ret === 0) {
      // 更新同步时间
      const now = Date.now();
      localStorage.setItem(LAST_SYNC_KEY, now.toString());
      lastSyncTime.value = new Date(now).toLocaleString();
      syncCount.value++;

      console.log('[AutoSync] ✅ 同步任务创建成功:', result.taskId);
      useToast().add({
        title: '自动同步已启动',
        description: `任务ID: ${result.taskId.substring(0, 15)}...`,
        color: 'blue',
      });
    } else {
      console.error('[AutoSync] ❌ 同步失败:', result.errmsg);
      useToast().add({
        title: '自动同步失败',
        description: result.errmsg,
        color: 'red',
      });
    }
  } catch (error: any) {
    console.error('[AutoSync] ❌ 同步出错:', error.message);
    useToast().add({
      title: '自动同步出错',
      description: error.message,
      color: 'red',
    });
  } finally {
    isSyncing.value = false;
  }
}

// 启动倒计时
function startCountdown() {
  updateNextSyncTime();
  countdownTimer = window.setInterval(() => {
    updateNextSyncTime();
  }, 60000); // 每分钟更新一次
}

// 停止倒计时
function stopCountdown() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

// 更新下次同步时间
function updateNextSyncTime() {
  if (!isEnabled.value) {
    nextSyncTime.value = '已关闭';
    return;
  }

  const lastSync = localStorage.getItem(LAST_SYNC_KEY);
  if (!lastSync) {
    nextSyncTime.value = '等待首次同步';
    return;
  }

  const nextSync = parseInt(lastSync) + SYNC_INTERVAL;
  const now = Date.now();
  const diff = nextSync - now;

  if (diff <= 0) {
    nextSyncTime.value = '即将同步';
  } else {
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    nextSyncTime.value = `${hours}小时${minutes}分钟后`;
  }
}

// 手动立即同步
async function syncNow() {
  if (isSyncing.value) {
    useToast().add({
      title: '同步中',
      description: '请等待当前同步完成',
      color: 'yellow',
    });
    return;
  }

  await performSync();
}

// 停止测试同步
function stopTestSync() {
  if (testSyncTimer.value) {
    clearInterval(testSyncTimer.value);
    testSyncTimer.value = null;
  }
  testSyncCountdown.value = 0;
}

// 测试同步（5秒后自动执行）
async function testSync() {
  if (isSyncing.value) {
    useToast().add({
      title: '同步中',
      description: '请等待当前同步完成',
      color: 'yellow',
    });
    return;
  }

  if (testSyncCountdown.value > 0) {
    // 如果已经在倒计时，取消测试
    stopTestSync();
    useToast().add({
      title: '测试已取消',
      description: '5秒倒计时已取消',
      color: 'gray',
    });
    return;
  }

  // 开始5秒倒计时
  testSyncCountdown.value = 5;
  testSyncTimer.value = window.setInterval(() => {
    testSyncCountdown.value--;
    if (testSyncCountdown.value <= 0) {
      stopTestSync();
      performSync();
    }
  }, 1000);

  useToast().add({
    title: '测试同步启动',
    description: '5秒后将自动执行同步',
    color: 'blue',
  });
}
</script>

<template>
  <div class="flex items-center gap-3 bg-white rounded-lg border px-4 py-2">
    <!-- 开关 -->
    <div class="flex items-center gap-2">
      <USwitch
        v-model="isEnabled"
        :disabled="isSyncing"
        @change="toggleAutoSync"
      />
      <span class="text-sm font-medium" :class="isEnabled ? 'text-green-600' : 'text-gray-400'">
        {{ isEnabled ? '自动同步开启' : '自动同步关闭' }}
      </span>
    </div>

    <!-- 分隔线 -->
    <div class="w-px h-6 bg-gray-200"></div>

    <!-- 状态信息 -->
    <div class="flex items-center gap-4 text-xs text-gray-500">
      <div class="flex items-center gap-1">
        <UIcon name="i-lucide-clock" class="w-4 h-4" />
        <span>下次: {{ nextSyncTime }}</span>
      </div>
      <div v-if="lastSyncTime" class="flex items-center gap-1">
        <UIcon name="i-lucide-check-circle" class="w-4 h-4" />
        <span>上次: {{ lastSyncTime }}</span>
      </div>
      <div v-if="syncCount > 0" class="flex items-center gap-1">
        <UIcon name="i-lucide-repeat" class="w-4 h-4" />
        <span>已同步: {{ syncCount }}次</span>
      </div>
    </div>

    <!-- 立即同步按钮 -->
    <UButton
      size="xs"
      :loading="isSyncing"
      :disabled="isSyncing"
      color="primary"
      variant="soft"
      icon="i-lucide-refresh-cw"
      @click="syncNow"
    >
      立即同步
    </UButton>

    <!-- 测试同步按钮 -->
    <UButton
      size="xs"
      :loading="isSyncing || testSyncCountdown > 0"
      :disabled="isSyncing"
      :color="testSyncCountdown > 0 ? 'red' : 'orange'"
      variant="soft"
      icon="i-lucide:flask-conical"
      @click="testSync"
    >
      {{ testSyncCountdown > 0 ? `取消测试 (${testSyncCountdown}s)` : '测试同步' }}
    </UButton>

    <!-- 帮助提示 -->
    <UTooltip text="每4小时自动同步一次文章">
      <UIcon name="i-lucide-help-circle" class="w-4 h-4 text-gray-400 cursor-help" />
    </UTooltip>
  </div>
</template>
