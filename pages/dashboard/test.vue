<template>
  <div class="h-full">
    <Teleport defer to="#title">
      <h1 class="text-[28px] leading-[34px] text-slate-12 dark:text-slate-50 font-bold">API 测试</h1>
    </Teleport>
    <div class="h-full p-6">
      <div class="bg-white dark:bg-slate-800 rounded-lg border border-gray-200 dark:border-slate-700 h-full p-4">
        <div class="flex items-center justify-between mb-4">
          <p class="text-gray-500 dark:text-gray-400">
            使用下方的调试按钮来测试 API 接口：
          </p>
          <UButton @click="viewLogs" color="gray" variant="outline" icon="i-lucide:file-text">
            查看日志
          </UButton>
        </div>
        <DebugModal initial-selected="根据关键字搜索公众号" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import DebugModal from '~/components/api/DebugModal.vue';

useHead({
  title: 'API 测试 | 微信公众号文章导出工具',
});

function viewLogs() {
  navigateTo('/dashboard/logs');
}
</script>

