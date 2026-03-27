<template>
  <div class="h-full">
    <Teleport defer to="#title">
      <h1 class="text-[28px] leading-[34px] text-slate-12 dark:text-slate-50 font-bold">API 测试</h1>
    </Teleport>
    <div class="h-full p-6">
      <div class="bg-white dark:bg-slate-800 rounded-lg border border-gray-200 dark:border-slate-700 h-full">
        <DebugModal />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
useHead({
  title: 'API 测试 | 微信公众号文章导出工具',
});
</script>
